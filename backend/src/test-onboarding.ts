import { supabase } from './config/supabase'
import { userService } from './services/user.service'

async function testOnboarding() {
  console.log('=== Teste: completeOnboarding idempotente ===\n')

  // Buscar usuários com bridge_customer_id
  const { data: users, error } = await supabase
    .from('users')
    .select('id, email, full_name, bridge_customer_id')
    .not('bridge_customer_id', 'is', null)

  if (error || !users) {
    console.error('Erro ao buscar usuários:', error)
    process.exit(1)
  }

  console.log(`Encontrados ${users.length} usuários com bridge_customer_id\n`)

  for (const user of users) {
    console.log(`--- ${user.full_name} (${user.email}) ---`)
    console.log(`  bridge_customer_id: ${user.bridge_customer_id}`)

    // Verificar estado atual
    const { data: wallet } = await supabase
      .from('wallets')
      .select('id, address, chain')
      .eq('user_id', user.id)
      .single()

    const { data: va } = await supabase
      .from('virtual_accounts')
      .select('id, account_number, bank_name')
      .eq('user_id', user.id)
      .single()

    console.log(`  Wallet existente: ${wallet ? `${wallet.address} (${wallet.chain})` : 'NÃO'}`)
    console.log(`  VA existente: ${va ? `${va.bank_name} (${va.account_number})` : 'NÃO'}`)

    try {
      console.log(`  Executando completeOnboarding...`)
      const result = await userService.completeOnboarding(user.id)
      console.log(`  ✅ Sucesso!`)
      console.log(`    Wallet: ${result.wallet.address} (${result.wallet.chain})`)
      console.log(`    VA: ${result.virtualAccount.bank_name} (${result.virtualAccount.account_number})`)
    } catch (err) {
      console.log(`  ❌ Erro: ${err instanceof Error ? err.message : err}`)
    }

    console.log('')
  }

  console.log('=== Teste concluído ===')
  process.exit(0)
}

testOnboarding()
