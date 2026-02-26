import { supabase } from '../config/supabase'
import { bridgeService } from './bridge.service'
import type { User, Wallet, VirtualAccount, BridgeExternalAccount, BridgeTransfer, BridgeVaSourceUsd, BridgeVaSourceBrl, PixDepositResponse, UnifiedTransaction, BridgeVaHistoryEvent } from '../types'

class UserService {
  // Complete onboarding - create wallet + virtual account (idempotent)
  async completeOnboarding(userId: string): Promise<{
    wallet: Wallet
    virtualAccount: VirtualAccount
  }> {
    // Get user
    const { data: user, error: userError } = await supabase
      .from('users')
      .select('*')
      .eq('id', userId)
      .single()

    if (userError || !user) {
      throw new Error('Usuário não encontrado')
    }

    if (!user.bridge_customer_id) {
      throw new Error('Usuário não tem customer ID da Bridge. Complete o KYC primeiro.')
    }

    // --- Step 1: Wallet (create only if missing) ---
    let wallet: Wallet

    const { data: existingWallet } = await supabase
      .from('wallets')
      .select('*')
      .eq('user_id', userId)
      .single()

    if (existingWallet) {
      console.log(`[Onboarding] Wallet já existe para ${user.email}, pulando criação`)
      wallet = existingWallet
    } else {
      console.log(`[Onboarding] Criando wallet para ${user.email}`)

      const bridgeWallet = await bridgeService.createWallet(
        user.bridge_customer_id,
        'solana'
      )

      const { data: newWallet, error: walletError } = await supabase
        .from('wallets')
        .insert({
          user_id: userId,
          bridge_wallet_id: bridgeWallet.id,
          chain: bridgeWallet.chain,
          address: bridgeWallet.address,
          balance_usdc: '0',
        })
        .select()
        .single()

      if (walletError || !newWallet) {
        throw new Error(`Erro ao criar wallet: ${walletError?.message}`)
      }

      wallet = newWallet
      console.log(`[Onboarding] Wallet criada: ${wallet.address} (${wallet.chain})`)
    }

    // --- Step 2: Virtual Account (create only if missing) ---
    let virtualAccount: VirtualAccount

    const { data: existingVa } = await supabase
      .from('virtual_accounts')
      .select('*')
      .eq('user_id', userId)
      .single()

    if (existingVa) {
      console.log(`[Onboarding] Virtual Account já existe para ${user.email}, pulando criação`)
      virtualAccount = existingVa
    } else {
      console.log(`[Onboarding] Criando Virtual Account para ${user.email}`)

      const bridgeVa = await bridgeService.createVirtualAccount(
        user.bridge_customer_id,
        wallet.address,
        {
          chain: 'solana',
          sourceCurrency: 'usd',
          destinationCurrency: 'usdc',
        }
      )

      const usdInstructions = bridgeVa.source_deposit_instructions as BridgeVaSourceUsd

      const { data: newVa, error: vaError } = await supabase
        .from('virtual_accounts')
        .insert({
          user_id: userId,
          bridge_virtual_account_id: bridgeVa.id,
          account_number: usdInstructions.bank_account_number,
          routing_number: usdInstructions.bank_routing_number,
          bank_name: usdInstructions.bank_name,
          status: bridgeVa.status,
        })
        .select()
        .single()

      if (vaError || !newVa) {
        throw new Error(`Erro ao criar virtual account: ${vaError?.message}`)
      }

      virtualAccount = newVa
      console.log(`[Onboarding] Virtual Account criada: ${virtualAccount.bank_name} (${virtualAccount.account_number})`)
    }

    return { wallet, virtualAccount }
  }

  // Get user wallet
  async getUserWallet(userId: string): Promise<Wallet | null> {
        const { data, error } = await supabase
          .from('wallets')
          .select('*')
          .eq('user_id', userId)
          .single()

      if (error) return null
        return data
  }

  // Get user virtual account
  async getUserVirtualAccount(userId: string): Promise<VirtualAccount | null> {
        const { data, error } = await supabase
          .from('virtual_accounts')
          .select('*')
          .eq('user_id', userId)
          .single()

      if (error) return null
        return data
  }

  // Get complete user profile (with KYC sync + auto-provisioning)
  async getUserProfile(userId: string): Promise<{
    user: Omit<User, 'password_hash'>
    wallet: Wallet | null
    virtualAccount: VirtualAccount | null
  }> {
    const { data: user, error: userError } = await supabase
      .from('users')
      .select('*')
      .eq('id', userId)
      .single()

    if (userError || !user) {
      throw new Error('Usuário não encontrado')
    }

    // Sync KYC status from Bridge
    if (user.bridge_customer_id) {
      try {
        const bridgeCustomer = await bridgeService.getCustomer(user.bridge_customer_id)
        const mapped = bridgeService.mapCustomerToKycStatus(bridgeCustomer)

        if (mapped.kyc_status !== user.kyc_status || mapped.tos_status !== user.tos_status) {
          console.log(`[KYC Sync] ${user.email}: kyc ${user.kyc_status} → ${mapped.kyc_status}, tos ${user.tos_status} → ${mapped.tos_status}`)

          await supabase
            .from('users')
            .update({ kyc_status: mapped.kyc_status, tos_status: mapped.tos_status })
            .eq('id', userId)

          user.kyc_status = mapped.kyc_status
          user.tos_status = mapped.tos_status
        }

        // Auto-provision wallet + VA when KYC approved
        if (mapped.kyc_status === 'approved') {
          const existingWallet = await this.getUserWallet(userId)
          const existingVa = await this.getUserVirtualAccount(userId)

          if (!existingWallet || !existingVa) {
            console.log(`[Auto-Provision] Criando wallet+VA para ${user.email}`)
            try {
              await this.completeOnboarding(userId)
            } catch (onboardingError) {
              console.error(`[Auto-Provision] Erro ao criar wallet+VA para ${user.email}:`, onboardingError)
            }
          }
        }
      } catch (syncError) {
        console.error(`[KYC Sync] Erro ao sincronizar KYC para ${user.email}:`, syncError)
      }
    }

    const wallet = await this.getUserWallet(userId)
    const virtualAccount = await this.getUserVirtualAccount(userId)

    // Sync wallet balance from Bridge
    if (wallet && user.bridge_customer_id) {
      try {
        const bridgeWallet = await bridgeService.getWallet(
          user.bridge_customer_id,
          wallet.bridge_wallet_id
        )

        if (bridgeWallet.balances && bridgeWallet.balances.length > 0) {
          const usdcBalance = bridgeWallet.balances.find((b: any) => b.currency === 'usdc')?.balance || '0'
          wallet.balance_usdc = usdcBalance

          await supabase
            .from('wallets')
            .update({ balance_usdc: usdcBalance })
            .eq('id', wallet.id)
        }
      } catch (error) {
        console.error('Erro ao buscar saldo da Bridge:', error)
      }
    }

    const { password_hash, ...userWithoutPassword } = user

    return {
      user: userWithoutPassword,
      wallet,
      virtualAccount,
    }
  }

  // Forced sync of KYC status + auto-provisioning
  async syncStatus(userId: string): Promise<{
    user: Omit<User, 'password_hash'>
    wallet: Wallet | null
    virtualAccount: VirtualAccount | null
    synced: {
      kyc_status: string | null
      tos_status: string | null
      wallet_created: boolean
      va_created: boolean
    }
  }> {
    const { data: user, error: userError } = await supabase
      .from('users')
      .select('*')
      .eq('id', userId)
      .single()

    if (userError || !user) {
      throw new Error('Usuário não encontrado')
    }

    const synced = {
      kyc_status: null as string | null,
      tos_status: null as string | null,
      wallet_created: false,
      va_created: false,
    }

    if (!user.bridge_customer_id) {
      const { password_hash, ...userWithoutPassword } = user
      return {
        user: userWithoutPassword,
        wallet: await this.getUserWallet(userId),
        virtualAccount: await this.getUserVirtualAccount(userId),
        synced,
      }
    }

    // Sync KYC from Bridge
    const bridgeCustomer = await bridgeService.getCustomer(user.bridge_customer_id)
    const mapped = bridgeService.mapCustomerToKycStatus(bridgeCustomer)

    if (mapped.kyc_status !== user.kyc_status || mapped.tos_status !== user.tos_status) {
      console.log(`[Sync] ${user.email}: kyc ${user.kyc_status} → ${mapped.kyc_status}, tos ${user.tos_status} → ${mapped.tos_status}`)

      await supabase
        .from('users')
        .update({ kyc_status: mapped.kyc_status, tos_status: mapped.tos_status })
        .eq('id', userId)

      user.kyc_status = mapped.kyc_status
      user.tos_status = mapped.tos_status
      synced.kyc_status = mapped.kyc_status
      synced.tos_status = mapped.tos_status
    }

    // Auto-provision if approved and missing wallet/VA
    if (mapped.kyc_status === 'approved') {
      const existingWallet = await this.getUserWallet(userId)
      const existingVa = await this.getUserVirtualAccount(userId)

      if (!existingWallet || !existingVa) {
        console.log(`[Sync] Auto-provisioning wallet+VA para ${user.email}`)
        const result = await this.completeOnboarding(userId)
        synced.wallet_created = !existingWallet
        synced.va_created = !existingVa
      }
    }

    const wallet = await this.getUserWallet(userId)
    const virtualAccount = await this.getUserVirtualAccount(userId)

    // Sync wallet balance
    if (wallet) {
      try {
        const bridgeWallet = await bridgeService.getWallet(
          user.bridge_customer_id,
          wallet.bridge_wallet_id
        )

        if (bridgeWallet.balances && bridgeWallet.balances.length > 0) {
          const usdcBalance = bridgeWallet.balances.find((b: any) => b.currency === 'usdc')?.balance || '0'
          wallet.balance_usdc = usdcBalance

          await supabase
            .from('wallets')
            .update({ balance_usdc: usdcBalance })
            .eq('id', wallet.id)
        }
      } catch (error) {
        console.error('Erro ao buscar saldo da Bridge:', error)
      }
    }

    const { password_hash, ...userWithoutPassword } = user

    return {
      user: userWithoutPassword,
      wallet,
      virtualAccount,
      synced,
    }
  }

  // Get deposit instructions from Bridge (live data)
  async getDepositInstructions(userId: string) {
    const { data: user, error: userError } = await supabase
      .from('users')
      .select('bridge_customer_id')
      .eq('id', userId)
      .single()

    if (userError || !user?.bridge_customer_id) {
      throw new Error('Usuário não encontrado ou sem customer Bridge')
    }

    const { data: va, error: vaError } = await supabase
      .from('virtual_accounts')
      .select('bridge_virtual_account_id')
      .eq('user_id', userId)
      .single()

    if (vaError || !va) {
      throw new Error('Virtual account não encontrada. Complete o onboarding primeiro.')
    }

    const bridgeVa = await bridgeService.getVirtualAccount(
      user.bridge_customer_id,
      va.bridge_virtual_account_id
    )

    const instructions = bridgeVa.source_deposit_instructions as BridgeVaSourceUsd

    return {
      status: bridgeVa.status,
      currency: instructions.currency,
      bank_name: instructions.bank_name,
      bank_address: (instructions as any).bank_address || null,
      routing_number: instructions.bank_routing_number,
      account_number: instructions.bank_account_number,
      beneficiary_name: instructions.bank_beneficiary_name,
      beneficiary_address: (instructions as any).bank_beneficiary_address || null,
      payment_rail: instructions.payment_rail,
      payment_rails: (instructions as any).payment_rails || [instructions.payment_rail],
      destination: {
        currency: bridgeVa.destination.currency,
        chain: bridgeVa.destination.payment_rail,
        address: bridgeVa.destination.address,
      },
    }
  }

  // Get PIX deposit QR code (BRL on-ramp)
  async getPixDeposit(userId: string): Promise<PixDepositResponse> {
    // Get user with bridge_customer_id
    const { data: user, error: userError } = await supabase
      .from('users')
      .select('bridge_customer_id')
      .eq('id', userId)
      .single()

    if (userError || !user?.bridge_customer_id) {
      throw new Error('Usuário não encontrado ou sem customer Bridge')
    }

    // Get wallet address for destination
    const { data: wallet, error: walletError } = await supabase
      .from('wallets')
      .select('address')
      .eq('user_id', userId)
      .single()

    if (walletError || !wallet) {
      throw new Error('Carteira não encontrada. Complete o onboarding primeiro.')
    }

    // List existing VAs from Bridge and find BRL one
    const virtualAccounts = await bridgeService.listVirtualAccounts(user.bridge_customer_id)
    let brlVa = virtualAccounts.find(
      (va) => va.source_deposit_instructions.currency === 'brl'
    )

    // If no BRL VA exists, create one
    if (!brlVa) {
      console.log(`[PixDeposit] Criando VA BRL para customer ${user.bridge_customer_id}`)
      brlVa = await bridgeService.createVirtualAccount(
        user.bridge_customer_id,
        wallet.address,
        {
          chain: 'solana',
          sourceCurrency: 'brl',
          destinationCurrency: 'usdc',
        }
      )
    }

    const instructions = brlVa.source_deposit_instructions as BridgeVaSourceBrl

    if (!instructions.br_code) {
      throw new Error('BR Code não disponível na resposta da Bridge')
    }

    return {
      qr_code: instructions.br_code,
      br_code: instructions.br_code,
      status: brlVa.status,
      currency: 'brl',
      payment_rail: 'pix',
      account_holder_name: instructions.account_holder_name || null,
      destination: {
        currency: brlVa.destination.currency,
        chain: brlVa.destination.payment_rail,
        address: brlVa.destination.address,
      },
      amount_range: {
        min: '10.00',
        max: null,
      },
      instructions: 'Escaneie o QR Code PIX no aplicativo do seu banco para depositar BRL. O valor será convertido automaticamente para USDC.',
    }
  }

  // Get ToS link for user
  async getTosLink(userId: string): Promise<{ tos_link: string | null; tos_status: string }> {
    const { data: user, error } = await supabase
      .from('users')
      .select('*')
      .eq('id', userId)
      .single()

    if (error || !user) {
      throw new Error('Usuário não encontrado')
    }

    // Already accepted
    if (user.tos_status === 'approved') {
      return { tos_link: null, tos_status: 'approved' }
    }

    // Has a saved link
    if (user.tos_link) {
      return { tos_link: user.tos_link, tos_status: user.tos_status }
    }

    // Legacy user without saved tos_link — fetch a fresh one from Bridge
    if (!user.bridge_customer_id) {
      throw new Error('Usuário não tem customer ID da Bridge. Complete o registro primeiro.')
    }

    const kycLink = await bridgeService.createKycLink({
      full_name: user.full_name,
      email: user.email,
      type: 'individual',
      endorsements: ['base', 'pix'],
    })

    const tosLink = kycLink.tos_link

    if (tosLink) {
      await supabase
        .from('users')
        .update({ tos_link: tosLink })
        .eq('id', userId)
    }

    return { tos_link: tosLink, tos_status: user.tos_status }
  }

  // Update KYC status
  async updateKycStatus(userId: string, kycStatus: string): Promise<void> {
        const { error } = await supabase
          .from('users')
          .update({ kyc_status: kycStatus })
          .eq('id', userId)

      if (error) {
              throw new Error(`Erro ao atualizar KYC: ${error.message}`)
      }
  }

  // Add external account via Bridge
  async addExternalAccount(
    userId: string,
    accountData: Parameters<typeof bridgeService.createExternalAccount>[1]
  ): Promise<BridgeExternalAccount> {
    const { data: user, error } = await supabase
      .from('users')
      .select('bridge_customer_id')
      .eq('id', userId)
      .single()

    if (error || !user) {
      throw new Error('Usuário não encontrado')
    }

    if (!user.bridge_customer_id) {
      throw new Error('Usuário não tem customer ID da Bridge. Complete o KYC primeiro.')
    }

    return bridgeService.createExternalAccount(user.bridge_customer_id, accountData)
  }

  // Get user external accounts from Bridge
  async getUserExternalAccounts(userId: string): Promise<BridgeExternalAccount[]> {
    const { data: user, error } = await supabase
      .from('users')
      .select('bridge_customer_id')
      .eq('id', userId)
      .single()

    if (error || !user) {
      throw new Error('Usuário não encontrado')
    }

    if (!user.bridge_customer_id) {
      throw new Error('Usuário não tem customer ID da Bridge')
    }

    return bridgeService.getExternalAccounts(user.bridge_customer_id)
  }

  // Get unified transaction history (transfers + deposits)
  async getUserTransfers(userId: string): Promise<UnifiedTransaction[]> {
    const { data: user, error } = await supabase
      .from('users')
      .select('bridge_customer_id')
      .eq('id', userId)
      .single()

    if (error || !user) {
      throw new Error('Usuário não encontrado')
    }

    if (!user.bridge_customer_id) {
      throw new Error('Usuário não tem customer ID da Bridge')
    }

    const customerId = user.bridge_customer_id

    // Fetch transfers and virtual accounts in parallel
    const [transfers, virtualAccounts] = await Promise.all([
      bridgeService.listTransfers(customerId).catch((err) => {
        console.error('[UnifiedHistory] Error fetching transfers:', err)
        return [] as BridgeTransfer[]
      }),
      bridgeService.listVirtualAccounts(customerId).catch((err) => {
        console.error('[UnifiedHistory] Error fetching virtual accounts:', err)
        return []
      }),
    ])

    // Fetch history for each virtual account in parallel
    const historyResults = await Promise.all(
      virtualAccounts.map((va) =>
        bridgeService.listVirtualAccountHistory(customerId, va.id).catch((err) => {
          console.error(`[UnifiedHistory] Error fetching history for VA ${va.id}:`, err)
          return [] as BridgeVaHistoryEvent[]
        })
      )
    )

    // Build a map of VA id -> VA for source/destination info
    const vaMap = new Map(virtualAccounts.map((va) => [va.id, va]))

    // Normalize transfers → UnifiedTransaction (withdrawal)
    const withdrawals: UnifiedTransaction[] = transfers.map((t) => ({
      id: t.id,
      direction: 'withdrawal' as const,
      state: t.state,
      amount: t.amount,
      currency: t.currency || t.source.currency,
      source: t.source,
      destination: t.destination,
      receipt: t.receipt,
      return_details: t.return_details,
      created_at: t.created_at,
      updated_at: t.updated_at,
    }))

    // Financial event types to include from VA history
    const financialEventTypes = new Set([
      'funds_scheduled', 'funds_received', 'payment_submitted',
      'payment_processed', 'in_review', 'refund',
    ])

    // Normalize deposit events → UnifiedTransaction (deposit)
    const deposits: UnifiedTransaction[] = []
    for (let i = 0; i < virtualAccounts.length; i++) {
      const va = virtualAccounts[i]
      const events = historyResults[i]

      for (const event of events) {
        if (!financialEventTypes.has(event.type)) continue

        deposits.push({
          id: event.deposit_id || event.id,
          direction: 'deposit' as const,
          state: event.type,
          amount: event.amount,
          currency: event.currency || event.source?.currency || va.source_deposit_instructions.currency,
          source: {
            currency: event.source?.currency || va.source_deposit_instructions.currency,
            payment_rail: event.source?.payment_rail || (va.source_deposit_instructions as any).payment_rail || 'unknown',
          },
          destination: {
            currency: event.destination_currency || va.destination.currency,
            payment_rail: event.destination_payment_rail || va.destination.payment_rail,
          },
          receipt: event.receipt,
          refund: event.refund,
          created_at: event.created_at,
          updated_at: event.created_at,
        })
      }
    }

    // Consolidate deposit events by deposit_id (keep latest state, merge receipts)
    const depositMap = new Map<string, UnifiedTransaction>()
    for (const dep of deposits) {
      const existing = depositMap.get(dep.id)
      if (!existing || new Date(dep.created_at) > new Date(existing.created_at)) {
        // Merge receipt data from earlier events if current is incomplete
        if (existing?.receipt && dep.receipt) {
          dep.receipt = { ...existing.receipt, ...dep.receipt }
        } else if (existing?.receipt && !dep.receipt) {
          dep.receipt = existing.receipt
        }
        // Keep the best amount (later events may have the final amount)
        if (!dep.amount && existing?.amount) {
          dep.amount = existing.amount
        }
        depositMap.set(dep.id, dep)
      } else if (existing) {
        // Current event is older — merge its receipt into the existing newer one
        if (dep.receipt && !existing.receipt) {
          existing.receipt = dep.receipt
        } else if (dep.receipt && existing.receipt) {
          existing.receipt = { ...dep.receipt, ...existing.receipt }
        }
        if (!existing.amount && dep.amount) {
          existing.amount = dep.amount
        }
      }
    }
    const consolidatedDeposits = Array.from(depositMap.values())

    // Merge and sort by created_at (most recent first)
    const unified = [...withdrawals, ...consolidatedDeposits].sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    )

    return unified
  }

  // ✅ FIXED: Create transfer (offramp from wallet to bank) with auto-detection of currency/rail
  async createUserTransfer(
    userId: string,
    params: {
      amount: string
      external_account_id?: string
      destination_currency?: string
      destination_payment_rail?: string
    }
  ): Promise<BridgeTransfer> {
    const { data: user, error: userError } = await supabase
      .from('users')
      .select('*')
      .eq('id', userId)
      .single()

    if (userError || !user) {
      throw new Error('Usuário não encontrado')
    }

    if (!user.bridge_customer_id) {
      throw new Error('Usuário não tem customer ID da Bridge')
    }

    // Get wallet from database
    const { data: dbWallet, error: walletError } = await supabase
      .from('wallets')
      .select('*')
      .eq('user_id', userId)
      .single()

    if (walletError || !dbWallet) {
      throw new Error('Carteira não encontrada')
    }

    // Get wallet balance from Bridge
    const bridgeWallet = await bridgeService.getWallet(
      user.bridge_customer_id,
      dbWallet.bridge_wallet_id
    )

    if (!bridgeWallet) {
      throw new Error('Carteira não encontrada na Bridge')
    }

    // Get USDC balance
    const usdcBalance = bridgeWallet.balances?.find(
      (b) => b.currency === 'usdc'
    )

    if (!usdcBalance || parseFloat(usdcBalance.balance) <= 0) {
      throw new Error('Saldo USDC insuficiente')
    }

    // Validate amount against balance
    const requestedAmount = parseFloat(params.amount)
    if (requestedAmount > parseFloat(usdcBalance.balance)) {
      throw new Error(
        `Saldo insuficiente. Disponível: ${usdcBalance.balance} USDC`
      )
    }

    // Resolve external account
    let externalAccountId = params.external_account_id

    if (!externalAccountId) {
      const externalAccounts = await bridgeService.getExternalAccounts(
        user.bridge_customer_id
      )

      if (!externalAccounts || externalAccounts.length === 0) {
        throw new Error(
          'Nenhuma conta bancária cadastrada. Cadastre uma conta antes de transferir.'
        )
      }

      externalAccountId = externalAccounts[0].id
    }

    // Fetch external account details to determine currency/rail
    const externalAccounts = await bridgeService.getExternalAccounts(
      user.bridge_customer_id
    )
    const selectedAccount = externalAccounts.find(acc => acc.id === externalAccountId)

    if (!selectedAccount) {
      throw new Error('Conta externa não encontrada')
    }

    console.log(`[Transfer] External account details:`, {
      id: selectedAccount.id,
      currency: selectedAccount.currency,
      account_type: selectedAccount.account_type,
      bank_name: selectedAccount.bank_name,
    })

    // Auto-detect destination currency and payment rail from external account
    let destinationCurrency = params.destination_currency
    let destinationPaymentRail = params.destination_payment_rail

    if (!destinationCurrency || !destinationPaymentRail) {
      const accountCurrency = selectedAccount.currency?.toLowerCase()

      if (accountCurrency === 'brl') {
        destinationCurrency = 'brl'
        destinationPaymentRail = 'pix'
      } else if (accountCurrency === 'usd') {
        destinationCurrency = 'usd'
        destinationPaymentRail = selectedAccount.account_type === 'us' ? 'ach' : 'wire'
      } else if (accountCurrency === 'eur') {
        destinationCurrency = 'eur'
        destinationPaymentRail = 'sepa'
      } else if (accountCurrency === 'mxn') {
        destinationCurrency = 'mxn'
        destinationPaymentRail = 'spei'
      } else {
        destinationCurrency = accountCurrency || 'usd'
        destinationPaymentRail = 'wire'
      }

      console.log(`[Transfer] Auto-detected: currency=${destinationCurrency}, rail=${destinationPaymentRail} from account ${selectedAccount.id} (raw currency: ${selectedAccount.currency})`)
    }

    // Build transfer payload matching Bridge API spec
    const transferPayload = {
      on_behalf_of: user.bridge_customer_id,
      amount: params.amount,
      source: {
        currency: 'usdc',
        payment_rail: 'bridge_wallet',
        bridge_wallet_id: dbWallet.bridge_wallet_id,
      },
      destination: {
        currency: destinationCurrency,
        payment_rail: destinationPaymentRail,
        external_account_id: externalAccountId,
      },
    }

    console.log(`[Transfer] Payload para Bridge API:`, JSON.stringify(transferPayload, null, 2))

    // Create transfer via Bridge
    const transfer = await bridgeService.createTransfer(transferPayload)

    console.log(`[Transfer] Bridge response (success):`, JSON.stringify(transfer, null, 2))

    return transfer
  }
}


export const userService = new UserService()
