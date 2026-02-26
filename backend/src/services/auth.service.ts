import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { supabase } from '../config/supabase'
import { config } from '../config'
import type { User, UserRegistration, UserLogin, JWTPayload } from '../types'
import { bridgeService } from './bridge.service'

class AuthService {
  // Register new user
  async register(data: UserRegistration): Promise<{
    user: Omit<User, 'password_hash'>
    token: string
  }> {
    const { email, password, full_name } = data

    // Check if user exists
    const { data: existingUser } = await supabase
      .from('users')
      .select('id')
      .eq('email', email)
      .single()

    if (existingUser) {
      throw new Error('Email já cadastrado')
    }

    // Hash password
    const password_hash = await bcrypt.hash(password, 10)

    // Create user in database
    const { data: newUser, error: createError } = await supabase
      .from('users')
      .insert({
        email,
        password_hash,
        full_name,
        kyc_status: 'not_started',
        tos_status: 'pending',
      })
      .select()
      .single()

    if (createError || !newUser) {
      throw new Error(`Erro ao criar usuário: ${createError?.message}`)
    }

    // Create customer + KYC/ToS links in Bridge (single call)
    try {
      console.log(`[Bridge] Criando KYC link para: ${email}`)

      const kycLink = await bridgeService.createKycLink({
        full_name,
        email,
        type: 'individual',
        endorsements: ['base', 'pix'],
      })

      console.log(`[Bridge] KYC link criado com sucesso:`, {
        id: kycLink.id,
        customer_id: kycLink.customer_id,
        kyc_status: kycLink.kyc_status,
        tos_status: kycLink.tos_status,
        has_kyc_link: !!kycLink.kyc_link,
        has_tos_link: !!kycLink.tos_link,
      })

      const bridgeCustomerId = kycLink.customer_id || kycLink.id
      const kycStatus = kycLink.kyc_status || 'pending'
      const tosStatus = kycLink.tos_status || 'pending'

      // Update user with all Bridge data
      const { error: updateError } = await supabase
        .from('users')
        .update({
          bridge_customer_id: bridgeCustomerId,
          kyc_link: kycLink.kyc_link,
          tos_link: kycLink.tos_link,
          kyc_status: kycStatus,
          tos_status: tosStatus,
        })
        .eq('id', newUser.id)

      if (updateError) {
        console.error(`[Bridge] Erro ao salvar dados Bridge no Supabase:`, updateError.message)
      }

      newUser.bridge_customer_id = bridgeCustomerId
      newUser.kyc_link = kycLink.kyc_link
      newUser.tos_link = kycLink.tos_link
      newUser.kyc_status = kycStatus
      newUser.tos_status = tosStatus
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error)
      console.error(`[Bridge] Falha ao criar customer para ${email}:`, errorMessage)
      console.error(`[Bridge] Stack:`, error instanceof Error ? error.stack : 'N/A')
      // Continue - user registered, can retry Bridge later
    }

    // Generate token
    const token = this.generateToken({
      userId: newUser.id,
      email: newUser.email,
    })

    const { password_hash: _, ...userWithoutPassword } = newUser

    return {
      user: userWithoutPassword,
      token,
    }
  }

  // Login
  async login(data: UserLogin): Promise<{
    user: Omit<User, 'password_hash'>
    token: string
  }> {
    const { email, password } = data

    // Get user
    const { data: user, error } = await supabase
      .from('users')
      .select('*')
      .eq('email', email)
      .single()

    if (error || !user) {
      throw new Error('Email ou senha inválidos')
    }

    // Verify password
    const isValid = await bcrypt.compare(password, user.password_hash)

    if (!isValid) {
      throw new Error('Email ou senha inválidos')
    }

    // Generate token
    const token = this.generateToken({
      userId: user.id,
      email: user.email,
    })

    const { password_hash, ...userWithoutPassword } = user

    return {
      user: userWithoutPassword,
      token,
    }
  }

  // ✅ FIX DEFINITIVO: Type assertions corretas para jwt.sign
  private generateToken(payload: JWTPayload): string {
    return jwt.sign(
      payload,
      config.jwt.secret as jwt.Secret,
      { expiresIn: config.jwt.expiresIn } as jwt.SignOptions
    )
  }

  // Verify JWT
  verifyToken(token: string): JWTPayload {
    try {
      return jwt.verify(token, config.jwt.secret) as JWTPayload
    } catch (error) {
      throw new Error('Token inválido ou expirado')
    }
  }

  // Retry Bridge customer creation for users missing it
  async retryBridgeSetup(userId: string): Promise<Omit<User, 'password_hash'>> {
    const { data: user, error } = await supabase
      .from('users')
      .select('*')
      .eq('id', userId)
      .single()

    if (error || !user) {
      throw new Error('Usuário não encontrado')
    }

    if (user.bridge_customer_id && user.kyc_link) {
      const { password_hash, ...userWithoutPassword } = user
      return userWithoutPassword
    }

    console.log(`[Bridge] Retry: criando KYC link para ${user.email}`)

    const kycLink = await bridgeService.createKycLink({
      full_name: user.full_name,
      email: user.email,
      type: 'individual',
      endorsements: ['base', 'pix'],
    })

    const bridgeCustomerId = kycLink.customer_id || kycLink.id

    const { error: updateError } = await supabase
      .from('users')
      .update({
        bridge_customer_id: bridgeCustomerId,
        kyc_link: kycLink.kyc_link,
        tos_link: kycLink.tos_link,
        kyc_status: kycLink.kyc_status || 'pending',
        tos_status: kycLink.tos_status || 'pending',
      })
      .eq('id', userId)

    if (updateError) {
      throw new Error(`Erro ao salvar dados Bridge: ${updateError.message}`)
    }

    user.bridge_customer_id = bridgeCustomerId
    user.kyc_link = kycLink.kyc_link
    user.tos_link = kycLink.tos_link
    user.kyc_status = kycLink.kyc_status || 'pending'
    user.tos_status = kycLink.tos_status || 'pending'

    const { password_hash, ...userWithoutPassword } = user
    return userWithoutPassword
  }

  // Change password and invalidate existing tokens
  async changePassword(userId: string, currentPassword: string, newPassword: string): Promise<void> {
    const { data: user, error } = await supabase
      .from('users')
      .select('id, password_hash')
      .eq('id', userId)
      .single()

    if (error || !user) {
      throw new Error('Usuário não encontrado')
    }

    const isValid = await bcrypt.compare(currentPassword, user.password_hash)
    if (!isValid) {
      throw new Error('Senha atual incorreta')
    }

    const password_hash = await bcrypt.hash(newPassword, 10)

    const { error: updateError } = await supabase
      .from('users')
      .update({
        password_hash,
        password_changed_at: new Date().toISOString(),
      })
      .eq('id', userId)

    if (updateError) {
      throw new Error(`Erro ao alterar senha: ${updateError.message}`)
    }
  }

  // Get user by ID
  async getUserById(userId: string): Promise<Omit<User, 'password_hash'> | null> {
    const { data: user, error } = await supabase
      .from('users')
      .select('*')
      .eq('id', userId)
      .single()

    if (error || !user) {
      return null
    }

    const { password_hash, ...userWithoutPassword } = user
    return userWithoutPassword
  }
}

export const authService = new AuthService()
