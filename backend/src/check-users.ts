import { supabase } from './config/supabase'
import { bridgeService } from './services/bridge.service'

async function main() {
  console.log('=== ItaPay - Check Users ===\n')

  // 1. List all users
  const { data: users, error: usersError } = await supabase
    .from('users')
    .select('id, email, full_name, kyc_status, tos_status, bridge_customer_id, kyc_link, created_at')
    .order('created_at', { ascending: true })

  if (usersError) {
    console.error('Erro ao buscar usuários:', usersError.message)
    process.exit(1)
  }

  if (!users || users.length === 0) {
    console.log('Nenhum usuário cadastrado.')
    process.exit(0)
  }

  console.log(`Total de usuários: ${users.length}\n`)

  for (const user of users) {
    console.log('─'.repeat(60))
    console.log(`Nome:       ${user.full_name}`)
    console.log(`Email:      ${user.email}`)
    console.log(`KYC:        ${user.kyc_status}`)
    console.log(`ToS:        ${user.tos_status}`)
    console.log(`Bridge ID:  ${user.bridge_customer_id || '(nenhum)'}`)
    console.log(`KYC Link:   ${user.kyc_link || '(nenhum)'}`)
    console.log(`Criado em:  ${user.created_at}`)

    // 3. Fetch linked wallets
    const { data: wallets, error: walletsError } = await supabase
      .from('wallets')
      .select('*')
      .eq('user_id', user.id)

    if (walletsError) {
      console.log(`  Wallets:  Erro - ${walletsError.message}`)
      continue
    }

    if (!wallets || wallets.length === 0) {
      console.log(`  Wallets:  (nenhuma)`)
      continue
    }

    for (const wallet of wallets) {
      console.log(`\n  Wallet:`)
      console.log(`    Chain:      ${wallet.chain}`)
      console.log(`    Address:    ${wallet.address}`)
      console.log(`    Bridge ID:  ${wallet.bridge_wallet_id}`)
      console.log(`    Saldo DB:   ${wallet.balance_usdc} USDC`)

      // 4. Fetch live balance from Bridge
      if (user.bridge_customer_id) {
        try {
          const bridgeWallet = await bridgeService.getWallet(
            user.bridge_customer_id,
            wallet.bridge_wallet_id
          )
          const usdc = bridgeWallet.balances?.find((b: any) => b.currency === 'usdc')
          console.log(`    Saldo Bridge: ${usdc?.balance ?? '0'} USDC`)
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err)
          console.log(`    Saldo Bridge: Erro - ${msg}`)
        }
      } else {
        console.log(`    Saldo Bridge: (sem bridge_customer_id)`)
      }
    }

    // Virtual accounts
    const { data: vas } = await supabase
      .from('virtual_accounts')
      .select('*')
      .eq('user_id', user.id)

    if (vas && vas.length > 0) {
      for (const va of vas) {
        console.log(`\n  Virtual Account:`)
        console.log(`    Bank:       ${va.bank_name}`)
        console.log(`    Account:    ${va.account_number}`)
        console.log(`    Routing:    ${va.routing_number}`)
        console.log(`    Status:     ${va.status}`)
      }
    } else {
      console.log(`\n  Virtual Account: (nenhuma)`)
    }
  }

  console.log('\n' + '─'.repeat(60))
  console.log('Verificação concluída.')
}

main().catch((err) => {
  console.error('Erro fatal:', err)
  process.exit(1)
})
