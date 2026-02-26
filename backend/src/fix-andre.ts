import { supabase } from './config/supabase'
import { bridgeService } from './services/bridge.service'

async function fixAndre() {
  console.log('=== Corrigindo bridge_customer_id do André ===\n')

  // Buscar André no Supabase
  const { data: user, error } = await supabase
    .from('users')
    .select('*')
    .eq('email', 'andre13.lamounier@gmail.com')
    .single()

  if (error || !user) {
    console.error('André não encontrado:', error)
    process.exit(1)
  }

  console.log(`ID Supabase: ${user.id}`)
  console.log(`bridge_customer_id atual: ${user.bridge_customer_id}`)
  console.log(`kyc_link atual: ${user.kyc_link}`)
  console.log(`kyc_status: ${user.kyc_status}`)
  console.log(`tos_status: ${user.tos_status}`)

  // Tentar verificar o ID atual na Bridge
  console.log(`\n--- Testando ID atual na Bridge ---`)
  try {
    const customer = await bridgeService.getCustomer(user.bridge_customer_id)
    console.log(`✅ ID atual é válido! Status: ${customer.status}`)
    console.log('Nenhuma correção necessária.')
    process.exit(0)
  } catch (err: any) {
    console.log(`❌ ID atual inválido: ${err.message}`)
  }

  // Chamar createKycLink - se email já existe, Bridge retorna existing_kyc_link
  console.log(`\n--- Buscando dados corretos via createKycLink ---`)
  try {
    const kycLink = await bridgeService.createKycLink({
      full_name: user.full_name,
      email: user.email,
      type: 'individual',
    })

    console.log(`\nDados retornados pela Bridge:`)
    console.log(`  id (kyc_link_id): ${kycLink.id}`)
    console.log(`  customer_id: ${kycLink.customer_id}`)
    console.log(`  kyc_link: ${kycLink.kyc_link}`)
    console.log(`  tos_link: ${kycLink.tos_link}`)
    console.log(`  kyc_status: ${kycLink.kyc_status}`)
    console.log(`  tos_status: ${kycLink.tos_status}`)

    const newCustomerId = kycLink.customer_id
    if (!newCustomerId) {
      console.error('\n❌ Bridge não retornou customer_id. Não é possível corrigir.')
      process.exit(1)
    }

    // Verificar se o novo customer_id funciona
    console.log(`\n--- Verificando novo customer_id: ${newCustomerId} ---`)
    try {
      const customer = await bridgeService.getCustomer(newCustomerId)
      console.log(`✅ Novo ID válido! Status: ${customer.status}, TOS: ${customer.has_accepted_terms_of_service}`)

      // Mapear status
      const mapped = bridgeService.mapCustomerToKycStatus(customer)
      console.log(`  kyc_status mapeado: ${mapped.kyc_status}`)
      console.log(`  tos_status mapeado: ${mapped.tos_status}`)

      // Atualizar no Supabase
      console.log(`\n--- Atualizando Supabase ---`)
      const { error: updateError } = await supabase
        .from('users')
        .update({
          bridge_customer_id: newCustomerId,
          kyc_link: kycLink.kyc_link,
          kyc_status: mapped.kyc_status,
          tos_status: mapped.tos_status,
        })
        .eq('id', user.id)

      if (updateError) {
        console.error('❌ Erro ao atualizar:', updateError)
        process.exit(1)
      }

      console.log(`✅ André corrigido!`)
      console.log(`  bridge_customer_id: ${user.bridge_customer_id} → ${newCustomerId}`)
      console.log(`  kyc_status: ${user.kyc_status} → ${mapped.kyc_status}`)
      console.log(`  tos_status: ${user.tos_status} → ${mapped.tos_status}`)
    } catch (err2: any) {
      console.error(`❌ Novo customer_id também inválido: ${err2.message}`)
      process.exit(1)
    }
  } catch (err: any) {
    console.error(`❌ Erro ao buscar dados da Bridge: ${err.message}`)
    process.exit(1)
  }

  process.exit(0)
}

fixAndre()
