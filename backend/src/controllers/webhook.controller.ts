import { Request, Response } from 'express'
import { supabase } from '../config/supabase'
import type { ApiResponse } from '../types'

// Bridge Webhook Event Types
interface BridgeWebhookEvent {
  api_version: string
  event_id: string
  event_category: string
  event_type: string
  event_object: any
  event_object_changes?: any
  event_created_at: string
}

interface KYCLinkUpdatedEvent {
  id: string
  full_name: string
  email: string
  type: 'individual' | 'business'
  kyc_link: string
  tos_link: string
  kyc_status: string
  tos_status: string
  customer_id?: string  // ← Aparece quando KYC é aprovado!
  created_at: string
}

export class WebhookController {
  // Bridge Webhook Handler
  async bridgeWebhook(req: Request, res: Response) {
    try {
      const event: BridgeWebhookEvent = req.body

      console.log('📨 Bridge Webhook received:', {
        event_id: event.event_id,
        event_type: event.event_type,
        event_category: event.event_category
      })

      // Handle KYC Link Updated
      if (event.event_category === 'kyc_link' && event.event_type === 'kyc_link.updated') {
        try {
          await this.handleKycLinkUpdated(event.event_object as KYCLinkUpdatedEvent)
        } catch (handlerError) {
          console.error('❌ Failed to handle KYC Link update:', {
            eventId: event.event_id,
            error: handlerError instanceof Error ? handlerError.message : String(handlerError),
          })
        }
      }

      // Always return 200 to acknowledge receipt
      return res.status(200).json({
        success: true,
        message: 'Webhook received'
      } as ApiResponse)

    } catch (error) {
      console.error('❌ Bridge Webhook error:', error)
      // Still return 200 to avoid retries
      return res.status(200).json({
        success: false,
        error: error instanceof Error ? error.message : 'Webhook processing error'
      } as ApiResponse)
    }
  }

  // Handle KYC Link Updated Event
  private async handleKycLinkUpdated(kycLink: KYCLinkUpdatedEvent) {
    console.log('🔄 Processing KYC Link update:', {
      id: kycLink.id,
      email: kycLink.email,
      kyc_status: kycLink.kyc_status,
      tos_status: kycLink.tos_status,
      customer_id: kycLink.customer_id,
    })

    // Try to find user by bridge_customer_id (could be kycLink.id or customer_id)
    let user: any = null

    // 1st: by customer_id (if present)
    if (kycLink.customer_id) {
      const { data, error } = await supabase
        .from('users')
        .select('*')
        .eq('bridge_customer_id', kycLink.customer_id)
        .single()
      if (error && error.code !== 'PGRST116') {
        console.error('❌ Supabase error querying by customer_id:', error.message)
      }
      user = data
    }

    // 2nd: by kycLink.id (initial registration stores this)
    if (!user) {
      const { data, error } = await supabase
        .from('users')
        .select('*')
        .eq('bridge_customer_id', kycLink.id)
        .single()
      if (error && error.code !== 'PGRST116') {
        console.error('❌ Supabase error querying by kycLink.id:', error.message)
      }
      user = data
    }

    // 3rd: by email (fallback)
    if (!user && kycLink.email) {
      const { data, error } = await supabase
        .from('users')
        .select('*')
        .eq('email', kycLink.email)
        .single()
      if (error && error.code !== 'PGRST116') {
        console.error('❌ Supabase error querying by email:', error.message)
      }
      user = data
    }

    if (!user) {
      console.error('❌ User not found for kyc_link:', kycLink.id, kycLink.email)
      return
    }

    // Map KYC link status values to our DB values
    // Bridge KYC link uses: incomplete, approved, rejected
    // Our DB uses: not_started, pending, approved, rejected
    let mappedKyc = kycLink.kyc_status
    if (mappedKyc === 'incomplete') mappedKyc = 'pending'

    let mappedTos = kycLink.tos_status
    if (mappedTos === 'approved' || mappedTos === 'accepted') mappedTos = 'approved'

    const updates: Record<string, string> = {
      kyc_status: mappedKyc,
      tos_status: mappedTos,
    }

    // If customer_id is provided, always update it (this is the real ID)
    if (kycLink.customer_id) {
      updates.bridge_customer_id = kycLink.customer_id
      console.log('✅ Updating bridge_customer_id to:', kycLink.customer_id)
    }

    const { error: updateError } = await supabase
      .from('users')
      .update(updates)
      .eq('id', user.id)

    if (updateError) {
      console.error('❌ Error updating user KYC status:', { userId: user.id, error: updateError.message })
      throw new Error(`Failed to update user KYC status: ${updateError.message}`)
    }

    console.log('✅ User updated:', user.email, `kyc: ${user.kyc_status} → ${mappedKyc}, tos: ${user.tos_status} → ${mappedTos}`)
  }
}

export const webhookController = new WebhookController()
