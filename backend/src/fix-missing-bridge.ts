import { supabase } from './config/supabase'
import { bridgeService } from './services/bridge.service'

async function main() {
  console.log('=== Fix: Create Bridge customers for users without one ===\n')

  const { data: users, error } = await supabase
    .from('users')
    .select('id, email, full_name, bridge_customer_id')
    .is('bridge_customer_id', null)
    .order('created_at', { ascending: true })

  if (error) {
    console.error('Erro ao buscar usuários:', error.message)
    process.exit(1)
  }

  if (!users || users.length === 0) {
    console.log('Todos os usuários já possuem Bridge customer.')
    process.exit(0)
  }

  console.log(`Usuários sem Bridge customer: ${users.length}\n`)

  let fixed = 0
  let failed = 0

  for (const user of users) {
    process.stdout.write(`${user.email} ... `)

    try {
      const kycLink = await bridgeService.createKycLink({
        full_name: user.full_name,
        email: user.email,
        type: 'individual',
      })

      const bridgeCustomerId = kycLink.customer_id || kycLink.id

      const { error: updateError } = await supabase
        .from('users')
        .update({
          bridge_customer_id: bridgeCustomerId,
          kyc_link: kycLink.kyc_link,
          kyc_status: kycLink.kyc_status || 'pending',
          tos_status: kycLink.tos_status || 'pending',
        })
        .eq('id', user.id)

      if (updateError) {
        console.log(`ERRO DB: ${updateError.message}`)
        failed++
        continue
      }

      console.log(`OK (customer_id: ${bridgeCustomerId})`)
      fixed++
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      console.log(`ERRO Bridge: ${msg}`)
      failed++
    }
  }

  console.log(`\n${'─'.repeat(60)}`)
  console.log(`Resumo: ${fixed} corrigido(s), ${failed} erro(s)`)
}

main().catch((err) => {
  console.error('Erro fatal:', err)
  process.exit(1)
})
