import { config } from '../config'
import type { BridgeCustomer, BridgeKycLinkResponse, BridgeWallet, BridgeVirtualAccount, BridgeExternalAccount, BridgeTransfer, BridgeVaHistoryEvent } from '../types'

class BridgeService {
  private apiKey: string
  private apiUrl: string

  constructor() {
    this.apiKey = config.bridge.apiKey
    this.apiUrl = config.bridge.apiUrl
  }

  private async request<T>(
    endpoint: string,
    options: {
      method?: string
      body?: any
      idempotencyKey?: string
    } = {}
  ): Promise<T> {
    const { method = 'GET', body, idempotencyKey } = options

    const headers: Record<string, string> = {
      'Api-Key': this.apiKey,
      'Content-Type': 'application/json',
    }

    if (idempotencyKey) {
      headers['Idempotency-Key'] = idempotencyKey
    }

    const response = await fetch(`${this.apiUrl}${endpoint}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    })

    if (!response.ok) {
      const errorData = (await response.json().catch(() => ({}))) as Record<string, any>

      // Log full Bridge error for debugging
      console.error(`[Bridge API] ${method} ${endpoint} → ${response.status}:`, JSON.stringify(errorData, null, 2))

      // Build descriptive error message including field-level details
      let errorMessage = `Bridge API error: ${errorData.message || response.statusText}`
      if (errorData.source) {
        errorMessage += ` | source: ${JSON.stringify(errorData.source)}`
      }
      if (errorData.destination) {
        errorMessage += ` | destination: ${JSON.stringify(errorData.destination)}`
      }
      if (errorData.errors) {
        errorMessage += ` | errors: ${JSON.stringify(errorData.errors)}`
      }
      if (errorData.fields) {
        errorMessage += ` | fields: ${JSON.stringify(errorData.fields)}`
      }

      const error = new Error(errorMessage) as any
      error.status = response.status
      error.bridgeData = errorData
      throw error
    }

    return response.json() as Promise<T>
  }

    // ✅ OTIMIZAÇÃO: Criar cliente diretamente (mais rápido que KYC Link)
    async createCustomer(data: {
          full_name: string
          email: string
          type?: 'individual' | 'business'
    }): Promise<BridgeCustomer> {
          const idempotencyKey = `customer-${Date.now()}-${Math.random()
                                                                 .toString(36)
                                                                 .substring(7)}`

          return this.request<BridgeCustomer>('/v0/customers', {
                  method: 'POST',
                  body: {
                            first_name: data.full_name.split(' ')[0] || data.full_name,
                            last_name: data.full_name.split(' ').slice(1).join(' ') || data.full_name,
                            email: data.email,
                            type: data.type || 'individual',
                  },
                  idempotencyKey,
          })
    }
  
  // Create KYC Link (creates customer + KYC/ToS links)
  async createKycLink(data: {
    full_name: string
    email: string
    type?: 'individual' | 'business'
    redirect_uri?: string
    endorsements?: string[]
  }): Promise<BridgeKycLinkResponse> {
    const idempotencyKey = `kyc-${Date.now()}-${Math.random()
      .toString(36)
      .substring(7)}`

    const body: Record<string, any> = {
      full_name: data.full_name,
      email: data.email,
      type: data.type || 'individual',
    }

    if (data.redirect_uri) {
      body.redirect_uri = data.redirect_uri
    }

    if (data.endorsements) {
      body.endorsements = data.endorsements
    }

    try {
      return await this.request<BridgeKycLinkResponse>('/v0/kyc_links', {
        method: 'POST',
        body,
        idempotencyKey,
      })
    } catch (error: any) {
      // Bridge returns existing KYC link data on duplicate email (400)
      if (error.bridgeData?.existing_kyc_link) {
        console.log('[Bridge] Email already has KYC link, using existing data')
        return error.bridgeData.existing_kyc_link as BridgeKycLinkResponse
      }
      throw error
    }
  }

  // Get Customer
  async getCustomer(customerId: string): Promise<BridgeCustomer> {
    return this.request<BridgeCustomer>(`/v0/customers/${customerId}`)
  }

  // Map Bridge customer status to our kyc_status
  mapCustomerToKycStatus(customer: BridgeCustomer): {
    kyc_status: string
    tos_status: string
  } {
    // Bridge uses 'status' field: active | pending | rejected | inactive
    // Our DB uses kyc_status: not_started | pending | approved | rejected
    let kyc_status: string
    switch (customer.status) {
      case 'active':
        kyc_status = 'approved'
        break
      case 'rejected':
        kyc_status = 'rejected'
        break
      default:
        kyc_status = 'pending'
    }

    const tos_status = customer.has_accepted_terms_of_service
      ? 'approved'
      : 'pending'

    return { kyc_status, tos_status }
  }

  // Create Wallet
  async createWallet(
    customerId: string,
    chain: 'solana' | 'ethereum' | 'base' = 'solana'
  ): Promise<BridgeWallet> {
    const idempotencyKey = `wallet-${Date.now()}-${Math.random()
      .toString(36)
      .substring(7)}`

    return this.request<BridgeWallet>(
      `/v0/customers/${customerId}/wallets`,
      {
        method: 'POST',
        body: { chain },
        idempotencyKey,
      }
    )
  }

  // Get Wallet with Balance
  async getWallet(
    customerId: string,
    walletId: string
  ): Promise<BridgeWallet> {
    return this.request<BridgeWallet>(
      `/v0/customers/${customerId}/wallets/${walletId}`
    )
  }

  // Create Virtual Account
  async createVirtualAccount(
    customerId: string,
    walletAddress: string,
    options: {
      chain?: 'solana' | 'ethereum' | 'base'
      sourceCurrency?: 'usd' | 'eur' | 'mxn' | 'brl'
      destinationCurrency?: 'usdc' | 'usdt'
    } = {}
  ): Promise<BridgeVirtualAccount> {
    const {
      chain = 'solana',
      sourceCurrency = 'usd',
      destinationCurrency = 'usdc',
    } = options

    const idempotencyKey = `va-${Date.now()}-${Math.random()
      .toString(36)
      .substring(7)}`

    return this.request<BridgeVirtualAccount>(
      `/v0/customers/${customerId}/virtual_accounts`,
      {
        method: 'POST',
        body: {
          source: {
            currency: sourceCurrency,
          },
          destination: {
            payment_rail: chain,
            currency: destinationCurrency,
            address: walletAddress,
          },
          developer_fee_percent: '0.0',
        },
        idempotencyKey,
      }
    )
  }

  // List Virtual Account History
  async listVirtualAccountHistory(
    customerId: string,
    virtualAccountId: string
  ): Promise<BridgeVaHistoryEvent[]> {
    const response = await this.request<{ data: BridgeVaHistoryEvent[] }>(
      `/v0/customers/${customerId}/virtual_accounts/${virtualAccountId}/history?limit=100`
    )
    return response.data || []
  }

  // List Virtual Accounts for a customer
  async listVirtualAccounts(
    customerId: string
  ): Promise<BridgeVirtualAccount[]> {
    const response = await this.request<{ data: BridgeVirtualAccount[] }>(
      `/v0/customers/${customerId}/virtual_accounts`
    )
    return response.data || []
  }

  // Get Virtual Account
  async getVirtualAccount(
    customerId: string,
    virtualAccountId: string
  ): Promise<BridgeVirtualAccount> {
    return this.request<BridgeVirtualAccount>(
      `/v0/customers/${customerId}/virtual_accounts/${virtualAccountId}`
    )
  }

  // Create External Account (US Bank / PIX)
  async createExternalAccount(
    customerId: string,
    accountData:
      | {
          currency: 'usd'
          account_owner_type: 'individual' | 'business'
          account_owner_name: string
          first_name: string
          last_name: string
          account_type: 'us'
          bank_name?: string
          account: {
            routing_number: string
            account_number: string
          }
          address: {
            street_line_1: string
            street_line_2?: string
            city: string
            state: string
            postal_code: string
            country: string
          }
        }
      | {
          currency: 'brl'
          account_owner_type: 'individual' | 'business'
          account_owner_name: string
          first_name?: string
          last_name?: string
          account_type: 'pix'
          bank_name?: string
          pix_key: {
            pix_key: string
            document_number?: string
          }
        }
  ): Promise<BridgeExternalAccount> {
    const idempotencyKey = `ea-${Date.now()}-${Math.random()
      .toString(36)
      .substring(7)}`

    return this.request<BridgeExternalAccount>(
      `/v0/customers/${customerId}/external_accounts`,
      {
        method: 'POST',
        body: accountData,
        idempotencyKey,
      }
    )
  }

  // Get External Accounts (Bridge returns { data: [...] })
  async getExternalAccounts(
    customerId: string
  ): Promise<BridgeExternalAccount[]> {
    const response = await this.request<{ data: BridgeExternalAccount[] }>(
      `/v0/customers/${customerId}/external_accounts`
    )
    return response.data || []
  }

  // Create Transfer (Offramp)
  async createTransfer(data: {
    on_behalf_of: string
    amount: string
    source: {
      currency: string
      payment_rail: string
      bridge_wallet_id?: string
      from_address?: string
    }
    destination: {
      currency: string
      payment_rail: string
      external_account_id?: string
      to_address?: string
    }
    developer_fee?: string
  }): Promise<BridgeTransfer> {
    const idempotencyKey = `transfer-${Date.now()}-${Math.random()
      .toString(36)
      .substring(7)}`

    return this.request<BridgeTransfer>('/v0/transfers', {
      method: 'POST',
      body: data,
      idempotencyKey,
    })
  }

  // Get Transfer
  async getTransfer(transferId: string): Promise<BridgeTransfer> {
    return this.request<BridgeTransfer>(`/v0/transfers/${transferId}`)
  }

  // Get Exchange Rates
  async getExchangeRates(from: string, to: string) {
    return this.request<{ midmarket_rate: string; buy_rate: string; sell_rate: string }>(
      `/v0/exchange_rates?from=${from}&to=${to}`
    )
  }

  // List Transfers for a customer
  async listTransfers(customerId: string): Promise<BridgeTransfer[]> {
    const response = await this.request<{ data: BridgeTransfer[] }>(
      `/v0/customers/${customerId}/transfers`
    )
    const transfers = response.data || []

    // Normalize amount: Bridge returns null for awaiting_funds transfers
    return transfers.map(t => ({
      ...t,
      amount: t.amount ?? '0',
    }))
  }
}

export const bridgeService = new BridgeService()
