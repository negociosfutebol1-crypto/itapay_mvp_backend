// User types
export interface User {
  id: string
  email: string
  password_hash: string
  full_name: string
  bridge_customer_id: string | null
  kyc_status: 'not_started' | 'pending' | 'approved' | 'rejected'
  kyc_link: string | null
  tos_link: string | null
  tos_status: 'pending' | 'approved'
  created_at: string
  updated_at: string
}

export interface UserRegistration {
  email: string
  password: string
  full_name: string
}

export interface UserLogin {
  email: string
  password: string
}

// Bridge API types

// Response from POST /v0/kyc_links
export interface BridgeKycLinkResponse {
  id: string
  customer_id?: string
  full_name: string
  email: string
  type: 'individual' | 'business'
  kyc_link: string
  tos_link: string
  kyc_status: string
  tos_status: string
  created_at: string
}

// Response from GET /v0/customers/{id}
export interface BridgeCustomer {
  id: string
  first_name: string
  last_name: string
  email: string
  status: 'active' | 'pending' | 'rejected' | 'inactive'
  type: 'individual' | 'business'
  has_accepted_terms_of_service: boolean
  endorsements?: Array<{
    name: string
    status: string
  }>
  capabilities?: {
    payin_crypto?: string
    payout_crypto?: string
    payin_fiat?: string
    payout_fiat?: string
  }
  rejection_reasons?: string[]
  created_at: string
  updated_at: string
}

export interface BridgeWallet {
  id: string
  chain: 'solana' | 'ethereum' | 'base'
  address: string
  created_at: string
  updated_at: string
  balances?: Array<{
    balance: string
    currency: string
    chain: string
  }>
}

export interface BridgeVaSourceUsd {
  currency: string
  bank_name: string
  bank_routing_number: string
  bank_account_number: string
  bank_beneficiary_name: string
  payment_rail: string
}

export interface BridgeVaSourceBrl {
  currency: 'brl'
  payment_rail: 'pix'
  br_code: string
  account_holder_name?: string
  pix_key?: string
}

export interface BridgeVirtualAccount {
  id: string
  status: string
  customer_id: string
  created_at: string
  source_deposit_instructions: BridgeVaSourceUsd | BridgeVaSourceBrl
  destination: {
    currency: string
    payment_rail: string
    address: string
  }
}

export interface PixDepositResponse {
  qr_code: string
  br_code: string
  status: string
  currency: string
  payment_rail: string
  account_holder_name: string | null
  destination: {
    currency: string
    chain: string
    address: string
  }
  amount_range: {
    min: string
    max: string | null
  }
  instructions: string
}

// Database types
export interface Wallet {
  id: string
  user_id: string
  bridge_wallet_id: string
  chain: string
  address: string
  balance_usdc: string
  created_at: string
  updated_at: string
}

export interface VirtualAccount {
  id: string
  user_id: string
  bridge_virtual_account_id: string
  account_number: string
  routing_number: string
  bank_name: string
  status: string
  created_at: string
  updated_at: string
}

// Bridge External Account
export interface BridgeExternalAccount {
  id: string
  customer_id: string
  currency: string
  bank_name?: string
  account_owner_name: string
  account_owner_type?: 'individual' | 'business'
  first_name?: string
  last_name?: string
  business_name?: string
  account_name?: string
  account_type: string
  account?: {
    routing_number?: string
    account_number?: string
    last_4?: string
    checking_or_savings?: string
  }
  last_4?: string
  iban?: string
  pix_key?: { pix_key?: string; account_preview?: string; document_number_last4?: string }
  active?: boolean
  created_at: string
  updated_at: string
}

// Bridge Transfer States
export type BridgeTransferState =
  | 'awaiting_funds'
  | 'in_review'
  | 'funds_received'
  | 'payment_submitted'
  | 'payment_processed'
  | 'canceled'
  | 'undeliverable'
  | 'returned'
  | 'refunded'

// Bridge Transfer Receipt
export interface BridgeTransferReceipt {
  initial_amount?: string
  developer_fee?: string
  exchange_fee?: string
  subtotal_amount?: string
  gas_fee?: string
  final_amount?: string
  exchange_rate?: string
  source_tx_hash?: string
  destination_tx_hash?: string
  url?: string
}

// Bridge Transfer
export interface BridgeTransfer {
  id: string
  state: BridgeTransferState
  on_behalf_of: string
  amount: string | null
  currency?: string
  client_reference_id?: string
  developer_fee?: string
  source: {
    currency: string
    payment_rail: string
  }
  destination: {
    currency: string
    payment_rail: string
  }
  receipt?: BridgeTransferReceipt
  return_details?: {
    reason?: string
  }
  created_at: string
  updated_at: string
}

// Virtual Account History Event Types
export type BridgeVaEventType =
  | 'funds_scheduled' | 'funds_received' | 'payment_submitted'
  | 'payment_processed' | 'in_review' | 'refund'
  | 'microdeposit' | 'account_update' | 'deactivation' | 'activation'

// Virtual Account History Event
export interface BridgeVaHistoryEvent {
  id: string
  type: BridgeVaEventType
  amount: string | null
  currency: string | null
  deposit_id?: string
  source?: { payment_rail?: string; currency?: string }
  destination_payment_rail?: string
  destination_currency?: string
  destination_tx_hash?: string
  developer_fee_amount?: string
  exchange_fee_amount?: string
  subtotal_amount?: string
  gas_fee?: string
  receipt?: BridgeTransferReceipt
  refund?: { amount?: string; reason?: string }
  created_at: string
}

// Unified Transaction (returned to frontend)
export interface UnifiedTransaction {
  id: string
  direction: 'deposit' | 'withdrawal'
  state: string
  amount: string | null
  currency: string | null
  source: { currency: string; payment_rail: string }
  destination: { currency: string; payment_rail: string }
  receipt?: BridgeTransferReceipt
  return_details?: { reason?: string }
  refund?: { amount?: string; reason?: string }
  created_at: string
  updated_at?: string
}

// Transaction PIN
export interface TransactionPin {
  id: string
  user_id: string
  pin_hash: string
  attempts: number
  locked_until: string | null
  created_at: string
  updated_at: string
}

export interface PinResetToken {
  id: string
  user_id: string
  token: string
  expires_at: string
  used: boolean
  created_at: string
}

// JWT
export interface JWTPayload {
  userId: string
  email: string
  iat?: number
  exp?: number
}

// API Response
export interface ApiResponse<T = any> {
  success: boolean
  data?: T
  error?: string
  message?: string
}
