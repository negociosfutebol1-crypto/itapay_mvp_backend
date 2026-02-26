import { Request, Response } from 'express'
import { z } from 'zod'
import { pinService } from '../services/pin.service'
import { auditService } from '../services/audit.service'
import type { ApiResponse } from '../types'

const pinSchema = z.object({
  pin: z.string().regex(/^\d{4}$/, 'PIN deve ter exatamente 4 digitos numericos'),
})

const resetSchema = z.object({
  token: z.string().min(1, 'Token e obrigatorio'),
  pin: z.string().regex(/^\d{4}$/, 'PIN deve ter exatamente 4 digitos numericos'),
})

class PinController {
  async getStatus(req: Request, res: Response) {
    try {
      if (!req.user) {
        return res.status(401).json({
          success: false,
          error: 'Nao autenticado',
        } as ApiResponse)
      }

      const result = await pinService.getStatus(req.user.userId)

      return res.status(200).json({
        success: true,
        data: result,
      } as ApiResponse)
    } catch (error) {
      return res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : 'Erro ao verificar status do PIN',
      } as ApiResponse)
    }
  }

  async create(req: Request, res: Response) {
    try {
      if (!req.user) {
        return res.status(401).json({
          success: false,
          error: 'Nao autenticado',
        } as ApiResponse)
      }

      const validatedData = pinSchema.parse(req.body)
      await pinService.create(req.user.userId, validatedData.pin)

      auditService.log(req.user.userId, 'PIN_CREATED', req)

      return res.status(201).json({
        success: true,
        message: 'PIN de transacao criado com sucesso',
      } as ApiResponse)
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({
          success: false,
          error: 'Erro de validacao',
          message: error.errors[0].message,
        } as ApiResponse)
      }

      return res.status(400).json({
        success: false,
        error: error instanceof Error ? error.message : 'Erro ao criar PIN',
      } as ApiResponse)
    }
  }

  async verify(req: Request, res: Response) {
    try {
      if (!req.user) {
        return res.status(401).json({
          success: false,
          error: 'Nao autenticado',
        } as ApiResponse)
      }

      const validatedData = pinSchema.parse(req.body)
      const result = await pinService.verify(req.user.userId, validatedData.pin)

      if (!result.success) {
        if (result.lockedUntil && result.attemptsRemaining === 0) {
          auditService.log(req.user.userId, 'PIN_BLOCKED', req, { lockedUntil: result.lockedUntil })
        } else {
          auditService.log(req.user.userId, 'PIN_FAILED', req, { attemptsRemaining: result.attemptsRemaining })
        }

        return res.status(403).json({
          success: false,
          error: result.lockedUntil && result.attemptsRemaining === 0
            ? 'PIN bloqueado por excesso de tentativas'
            : 'PIN incorreto',
          data: {
            attemptsRemaining: result.attemptsRemaining,
            lockedUntil: result.lockedUntil,
          },
        } as ApiResponse)
      }

      auditService.log(req.user.userId, 'PIN_VERIFIED', req)

      return res.status(200).json({
        success: true,
        message: 'PIN verificado com sucesso',
      } as ApiResponse)
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({
          success: false,
          error: 'Erro de validacao',
          message: error.errors[0].message,
        } as ApiResponse)
      }

      return res.status(400).json({
        success: false,
        error: error instanceof Error ? error.message : 'Erro ao verificar PIN',
      } as ApiResponse)
    }
  }

  async requestReset(req: Request, res: Response) {
    try {
      if (!req.user) {
        return res.status(401).json({
          success: false,
          error: 'Nao autenticado',
        } as ApiResponse)
      }

      await pinService.requestReset(req.user.userId, req.user.email)

      auditService.log(req.user.userId, 'PIN_RESET', req)

      return res.status(200).json({
        success: true,
        message: 'Token de reset enviado. Verifique seu email.',
      } as ApiResponse)
    } catch (error) {
      return res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : 'Erro ao solicitar reset do PIN',
      } as ApiResponse)
    }
  }

  async reset(req: Request, res: Response) {
    try {
      const validatedData = resetSchema.parse(req.body)
      await pinService.reset(validatedData.token, validatedData.pin)

      return res.status(200).json({
        success: true,
        message: 'PIN resetado com sucesso',
      } as ApiResponse)
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({
          success: false,
          error: 'Erro de validacao',
          message: error.errors[0].message,
        } as ApiResponse)
      }

      return res.status(400).json({
        success: false,
        error: error instanceof Error ? error.message : 'Erro ao resetar PIN',
      } as ApiResponse)
    }
  }
}

export const pinController = new PinController()
