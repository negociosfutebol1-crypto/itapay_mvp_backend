import { supabase } from './config/supabase'
import { bridgeService } from './services/bridge.service'

async function main() {
  console.log('=== Sync KYC Status: Bridge → Supabase ===\n')

  const { data: users, error } = await supabase
    .from('users')
    .select('id, email, full_name, bridge_customer_id, kyc_status, tos_status')
    .not('bridge_customer_id', 'is', null)
    .order('created_at', { ascending: true })

  if (error) {
    console.error('Erro ao buscar usuários:', error.message)
    process.exit(1)
  }

  if (!users || users.length === 0) {
    console.log('Nenhum usuário com bridge_customer_id encontrado.')
    process.exit(0)
  }

  console.log(`Usuários com Bridge ID: ${users.length}\n`)

  let updated = 0
  let failed = 0

  for (const user of users) {
    process.stdout.write(`${user.email} ... `)

    try {
      const customer = await bridgeService.getCustomer(user.bridge_customer_id)

      // Map Bridge fields to our DB fields:
      //   Bridge customer.status (active|pending|rejected) → our kyc_status
      //   Bridge customer.has_accepted_terms_of_service (bool) → our tos_status
      const mapped = bridgeService.mapCustomerToKycStatus(customer)

      const kycChanged = mapped.kyc_status !== user.kyc_status
      const tosChanged = mapped.tos_status !== user.tos_status

      console.log(
        `Bridge: status=${customer.status}, tos=${customer.has_accepted_terms_of_service}` +
        ` → kyc=${mapped.kyc_status}, tos=${mapped.tos_status}`
      )

      if (!kycChanged && !tosChanged) {
        console.log(`  ↳ Sem mudança`)
        continue
      }

      const { error: updateError } = await supabase
        .from('users')
        .update({
          kyc_status: mapped.kyc_status,
          tos_status: mapped.tos_status,
        })
        .eq('id', user.id)

      if (updateError) {
        console.log(`  ↳ ERRO ao salvar: ${updateError.message}`)
        failed++
        continue
      }

      const changes: string[] = []
      if (kycChanged) changes.push(`kyc: ${user.kyc_status} → ${mapped.kyc_status}`)
      if (tosChanged) changes.push(`tos: ${user.tos_status} → ${mapped.tos_status}`)

      console.log(`  ↳ ATUALIZADO (${changes.join(', ')})`)
      updated++
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      console.log(`ERRO Bridge: ${msg}`)
      failed++
    }
  }

  console.log(`\n${'─'.repeat(60)}`)
  console.log(`Resumo: ${updated} atualizado(s), ${failed} erro(s), ${users.length - updated - failed} sem mudança`)
}

main().catch((err) => {
  console.error('Erro fatal:', err)
  process.exit(1)
})
