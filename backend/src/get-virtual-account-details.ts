import { supabase } from './config/supabase'
import { config } from './config'

async function bridgeGet(endpoint: string) {
  const res = await fetch(`${config.bridge.apiUrl}${endpoint}`, {
    headers: {
      'Api-Key': config.bridge.apiKey,
      'Content-Type': 'application/json',
    },
  })
  if (!res.ok) {
    const err = await res.text().catch(() => res.statusText)
    throw new Error(`Bridge ${res.status}: ${err}`)
  }
  return res.json()
}

function printObject(obj: any, indent = 0) {
  const pad = '  '.repeat(indent)
  for (const [key, value] of Object.entries(obj)) {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      console.log(`${pad}${key}:`)
      printObject(value, indent + 1)
    } else if (Array.isArray(value)) {
      console.log(`${pad}${key}: [${value.length} items]`)
      value.forEach((item, i) => {
        console.log(`${pad}  [${i}]:`)
        if (typeof item === 'object') {
          printObject(item, indent + 2)
        } else {
          console.log(`${pad}    ${item}`)
        }
      })
    } else {
      console.log(`${pad}${key}: ${value}`)
    }
  }
}

async function main() {
  console.log('=== Virtual Account Details - Isabela ===\n')

  // 1. Buscar Isabela no Supabase
  const { data: user, error } = await supabase
    .from('users')
    .select('*')
    .eq('email', 'isabelapiqui@gmail.com')
    .single()

  if (error || !user) {
    console.error('Usuário não encontrado:', error?.message)
    process.exit(1)
  }

  console.log(`Nome: ${user.full_name}`)
  console.log(`Email: ${user.email}`)
  console.log(`Bridge Customer ID: ${user.bridge_customer_id}`)
  console.log()

  const customerId = user.bridge_customer_id

  // 2. Buscar virtual account do Supabase
  const { data: va } = await supabase
    .from('virtual_accounts')
    .select('*')
    .eq('user_id', user.id)
    .single()

  if (va) {
    console.log('─'.repeat(60))
    console.log('VIRTUAL ACCOUNT (Supabase DB):')
    printObject(va)
  }

  // 3. Buscar liquidity_accounts na Bridge
  console.log('\n' + '─'.repeat(60))
  console.log('LIQUIDITY ACCOUNTS (Bridge API):')
  try {
    const liquidityAccounts = await bridgeGet(
      `/v0/customers/${customerId}/liquidity_accounts`
    )
    console.log('\nResponse completa:')
    printObject(liquidityAccounts)
  } catch (err) {
    console.log(`Erro: ${err instanceof Error ? err.message : err}`)
  }

  // 4. Buscar virtual_accounts na Bridge
  console.log('\n' + '─'.repeat(60))
  console.log('VIRTUAL ACCOUNTS (Bridge API):')
  try {
    const virtualAccounts = await bridgeGet(
      `/v0/customers/${customerId}/virtual_accounts`
    )
    console.log('\nResponse completa:')
    printObject(virtualAccounts)
  } catch (err) {
    console.log(`Erro: ${err instanceof Error ? err.message : err}`)
  }

  // 5. Buscar detalhes da virtual account específica
  if (va?.bridge_virtual_account_id) {
    console.log('\n' + '─'.repeat(60))
    console.log(`VIRTUAL ACCOUNT DETAIL (ID: ${va.bridge_virtual_account_id}):`)
    try {
      const vaDetail = await bridgeGet(
        `/v0/customers/${customerId}/virtual_accounts/${va.bridge_virtual_account_id}`
      )
      console.log('\nResponse completa:')
      printObject(vaDetail)
    } catch (err) {
      console.log(`Erro: ${err instanceof Error ? err.message : err}`)
    }
  }

  // 6. Buscar customer details na Bridge
  console.log('\n' + '─'.repeat(60))
  console.log('CUSTOMER DETAILS (Bridge API):')
  try {
    const customer = await bridgeGet(`/v0/customers/${customerId}`)
    console.log('\nResponse completa:')
    printObject(customer)
  } catch (err) {
    console.log(`Erro: ${err instanceof Error ? err.message : err}`)
  }

  // 7. Buscar external accounts
  console.log('\n' + '─'.repeat(60))
  console.log('EXTERNAL ACCOUNTS (Bridge API):')
  try {
    const externalAccounts = await bridgeGet(
      `/v0/customers/${customerId}/external_accounts`
    )
    console.log('\nResponse completa:')
    printObject(externalAccounts)
  } catch (err) {
    console.log(`Erro: ${err instanceof Error ? err.message : err}`)
  }

  console.log('\n' + '─'.repeat(60))
  console.log('Concluído.')
}

main().catch((err) => {
  console.error('Erro fatal:', err)
  process.exit(1)
})
