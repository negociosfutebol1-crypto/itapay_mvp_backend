import bcrypt from 'bcryptjs'
import crypto from 'crypto'
import { supabase } from '../config/supabase'
import type { TransactionPin, PinResetToken } from '../types'

class PinService {
  async getStatus(userId: string): Promise<{ hasPin: boolean }> {
    const { data } = await supabase
      .from('transaction_pins')
      .select('id')
      .eq('user_id', userId)
      .single()

    return { hasPin: !!data }
  }

  async create(userId: string, pin: string): Promise<void> {
    if (!/^\d{4}$/.test(pin)) {
      throw new Error('PIN deve ter exatamente 4 digitos numericos')
    }

    const { data: existing } = await supabase
      .from('transaction_pins')
      .select('id')
      .eq('user_id', userId)
      .single()

    if (existing) {
      throw new Error('PIN de transacao ja cadastrado')
    }

    const pin_hash = await bcrypt.hash(pin, 10)

    const { error } = await supabase
      .from('transaction_pins')
      .insert({
        user_id: userId,
        pin_hash,
      })

    if (error) {
      throw new Error(`Erro ao criar PIN: ${error.message}`)
    }
  }

  async verify(userId: string, pin: string): Promise<{
    success: boolean
    attemptsRemaining?: number
    lockedUntil?: string
  }> {
    const { data: pinRecord, error } = await supabase
      .from('transaction_pins')
      .select('*')
      .eq('user_id', userId)
      .single()

    if (error || !pinRecord) {
      throw new Error('PIN de transacao nao cadastrado')
    }

    const record = pinRecord as TransactionPin

    // Check if locked
    if (record.locked_until) {
      const lockedUntil = new Date(record.locked_until)
      if (lockedUntil > new Date()) {
        return {
          success: false,
          attemptsRemaining: 0,
          lockedUntil: record.locked_until,
        }
      }

      // Lock expired, reset attempts
      await supabase
        .from('transaction_pins')
        .update({ attempts: 0, locked_until: null })
        .eq('id', record.id)

      record.attempts = 0
    }

    const isValid = await bcrypt.compare(pin, record.pin_hash)

    if (isValid) {
      // Reset attempts on success
      if (record.attempts > 0) {
        await supabase
          .from('transaction_pins')
          .update({ attempts: 0, locked_until: null })
          .eq('id', record.id)
      }

      return { success: true }
    }

    // Wrong PIN
    const newAttempts = record.attempts + 1
    const maxAttempts = 3

    const updateData: Record<string, any> = { attempts: newAttempts }

    if (newAttempts >= maxAttempts) {
      const lockedUntil = new Date(Date.now() + 30 * 60 * 1000) // 30 minutes
      updateData.locked_until = lockedUntil.toISOString()
    }

    await supabase
      .from('transaction_pins')
      .update(updateData)
      .eq('id', record.id)

    return {
      success: false,
      attemptsRemaining: Math.max(0, maxAttempts - newAttempts),
      lockedUntil: updateData.locked_until || undefined,
    }
  }

  async requestReset(userId: string, email: string): Promise<void> {
    const token = crypto.randomBytes(32).toString('hex')
    const expires_at = new Date(Date.now() + 60 * 60 * 1000).toISOString() // 1 hour

    const { error } = await supabase
      .from('pin_reset_tokens')
      .insert({
        user_id: userId,
        token,
        expires_at,
      })

    if (error) {
      throw new Error(`Erro ao gerar token de reset: ${error.message}`)
    }

    // In production, send email. For now, log to console.
    console.log(`[PIN RESET] Token for ${email}: ${token}`)
  }

  async reset(token: string, newPin: string): Promise<void> {
    if (!/^\d{4}$/.test(newPin)) {
      throw new Error('PIN deve ter exatamente 4 digitos numericos')
    }

    const { data: tokenRecord, error: tokenError } = await supabase
      .from('pin_reset_tokens')
      .select('*')
      .eq('token', token)
      .eq('used', false)
      .single()

    if (tokenError || !tokenRecord) {
      throw new Error('Token invalido ou ja utilizado')
    }

    const record = tokenRecord as PinResetToken

    if (new Date(record.expires_at) < new Date()) {
      throw new Error('Token expirado')
    }

    const pin_hash = await bcrypt.hash(newPin, 10)

    // Update PIN
    const { error: updateError } = await supabase
      .from('transaction_pins')
      .update({ pin_hash, attempts: 0, locked_until: null })
      .eq('user_id', record.user_id)

    if (updateError) {
      throw new Error(`Erro ao resetar PIN: ${updateError.message}`)
    }

    // Mark token as used
    await supabase
      .from('pin_reset_tokens')
      .update({ used: true })
      .eq('id', record.id)
  }
}

export const pinService = new PinService()
