import { Request, Response } from 'express'
import { authService } from '../services/auth.service'
import { auditService } from '../services/audit.service'
import { z } from 'zod'
import type { ApiResponse } from '../types'

// Validation schemas
const registerSchema = z.object({
  email: z.string().email('Email inválido'),
  password: z.string().min(8, 'Senha deve ter no mínimo 8 caracteres'),
  full_name: z.string().min(2, 'Nome deve ter no mínimo 2 caracteres'),
})

const loginSchema = z.object({
  email: z.string().email('Email inválido'),
  password: z.string().min(1, 'Senha obrigatória'),
})

const changePasswordSchema = z.object({
  current_password: z.string().min(1, 'Senha atual obrigatória'),
  new_password: z.string().min(8, 'Nova senha deve ter no mínimo 8 caracteres'),
})

export class AuthController {
  // Register
  async register(req: Request, res: Response) {
    try {
      const validatedData = registerSchema.parse(req.body)
      const result = await authService.register(validatedData)

      return res.status(201).json({
        success: true,
        data: result,
        message: 'Usuário criado com sucesso',
      } as ApiResponse)
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({
          success: false,
          error: 'Erro de validação',
          message: error.errors[0].message,
        } as ApiResponse)
      }

      return res.status(400).json({
        success: false,
        error: error instanceof Error ? error.message : 'Erro ao criar usuário',
      } as ApiResponse)
    }
  }

  // Login
  async login(req: Request, res: Response) {
    try {
      const validatedData = loginSchema.parse(req.body)
      const result = await authService.login(validatedData)

      auditService.log(result.user.id, 'LOGIN_SUCCESS', req, { email: validatedData.email })

      return res.status(200).json({
        success: true,
        data: result,
        message: 'Login realizado com sucesso',
      } as ApiResponse)
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({
          success: false,
          error: 'Erro de validação',
          message: error.errors[0].message,
        } as ApiResponse)
      }

      auditService.log(null, 'LOGIN_FAILED', req, { email: req.body?.email })

      return res.status(401).json({
        success: false,
        error: error instanceof Error ? error.message : 'Erro ao fazer login',
      } as ApiResponse)
    }
  }

  // Get current user
  async me(req: Request, res: Response) {
    try {
      if (!req.user) {
        return res.status(401).json({
          success: false,
          error: 'Não autenticado',
        } as ApiResponse)
      }

      const user = await authService.getUserById(req.user.userId)

      if (!user) {
        return res.status(404).json({
          success: false,
          error: 'Usuário não encontrado',
        } as ApiResponse)
      }

      return res.status(200).json({
        success: true,
        data: { user },
      } as ApiResponse)
    } catch (error) {
      return res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : 'Erro ao buscar usuário',
      } as ApiResponse)
    }
  }

  // Change password
  async changePassword(req: Request, res: Response) {
    try {
      if (!req.user) {
        return res.status(401).json({
          success: false,
          error: 'Não autenticado',
        } as ApiResponse)
      }

      const validatedData = changePasswordSchema.parse(req.body)
      await authService.changePassword(
        req.user.userId,
        validatedData.current_password,
        validatedData.new_password
      )

      auditService.log(req.user.userId, 'PASSWORD_CHANGED', req)

      return res.status(200).json({
        success: true,
        message: 'Senha alterada com sucesso. Faça login novamente.',
      } as ApiResponse)
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({
          success: false,
          error: 'Erro de validação',
          message: error.errors[0].message,
        } as ApiResponse)
      }

      return res.status(400).json({
        success: false,
        error: error instanceof Error ? error.message : 'Erro ao alterar senha',
      } as ApiResponse)
    }
  }

  // Retry Bridge setup (for users who registered before Bridge integration)
  async retryBridge(req: Request, res: Response) {
    try {
      if (!req.user) {
        return res.status(401).json({
          success: false,
          error: 'Não autenticado',
        } as ApiResponse)
      }

      const user = await authService.retryBridgeSetup(req.user.userId)

      return res.status(200).json({
        success: true,
        data: { user },
        message: 'Bridge setup concluído',
      } as ApiResponse)
    } catch (error) {
      return res.status(400).json({
        success: false,
        error: error instanceof Error ? error.message : 'Erro ao criar customer Bridge',
      } as ApiResponse)
    }
  }
}

export const authController = new AuthController()
