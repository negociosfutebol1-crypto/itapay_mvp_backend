import { Request, Response } from 'express'
import { z } from 'zod'
import { userService } from '../services/user.service'
import { auditService } from '../services/audit.service'
import type { ApiResponse } from '../types'

const addressSchema = z.object({
  street_line_1: z.string().min(4, 'Endereço deve ter pelo menos 4 caracteres'),
  street_line_2: z.string().min(1).optional(),
  city: z.string().min(1, 'Cidade é obrigatória'),
  state: z.string().min(1, 'Estado é obrigatório'),
  postal_code: z.string().min(1, 'CEP é obrigatório'),
  country: z.string().length(3, 'País deve ser código ISO 3166-1 alpha-3 (ex: USA, BRA)'),
})

const externalAccountSchema = z.discriminatedUnion('account_type', [
  z.object({
    account_type: z.literal('ach'),
    account_owner_name: z.string().min(1, 'Nome do titular é obrigatório'),
    bank_name: z.string().min(1, 'Nome do banco é obrigatório'),
    routing_number: z.string().length(9, 'Routing number deve ter 9 dígitos'),
    account_number: z.string().min(1, 'Account number é obrigatório'),
    address: addressSchema,
  }),
  z.object({
    account_type: z.literal('pix'),
    account_owner_name: z.string().min(1, 'Nome do titular é obrigatório'),
    pix_key: z.string().min(1, 'Chave PIX é obrigatória'),
    bank_name: z.string().optional(),
    document_number: z.string().optional(),
  }),
])

// ✅ FIXED: Added 'brl' to currency and 'pix' to payment_rail
const transferSchema = z.object({
  amount: z
    .string()
    .regex(/^\d+(\.\d{1,2})?$/, 'Valor deve ser numérico com até 2 casas decimais')
    .refine((v) => parseFloat(v) > 0, 'Valor deve ser maior que zero'),
  external_account_id: z.string().uuid().optional(),
  destination_currency: z.enum(['usd', 'brl', 'eur', 'mxn']).optional(),
  destination_payment_rail: z.enum(['ach', 'pix', 'wire', 'sepa']).optional(),
})

export class UserController {
  // Get profile
  async getProfile(req: Request, res: Response) {
    try {
      if (!req.user) {
        return res.status(401).json({
          success: false,
          error: 'Não autenticado',
        } as ApiResponse)
      }

      const profile = await userService.getUserProfile(req.user.userId)

      auditService.log(req.user.userId, 'PROFILE_VIEWED', req)

      return res.status(200).json({
        success: true,
        data: profile,
      } as ApiResponse)
    } catch (error) {
      return res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : 'Erro ao buscar perfil',
      } as ApiResponse)
    }
  }

  // Complete onboarding
  async completeOnboarding(req: Request, res: Response) {
    try {
      if (!req.user) {
        return res.status(401).json({
          success: false,
          error: 'Não autenticado',
        } as ApiResponse)
      }

      const result = await userService.completeOnboarding(req.user.userId)

      return res.status(201).json({
        success: true,
        data: result,
        message: 'Onboarding completado com sucesso',
      } as ApiResponse)
    } catch (error) {
      return res.status(400).json({
        success: false,
        error: error instanceof Error ? error.message : 'Erro no onboarding',
      } as ApiResponse)
    }
  }

  // Get wallet
  async getWallet(req: Request, res: Response) {
    try {
      if (!req.user) {
        return res.status(401).json({
          success: false,
          error: 'Não autenticado',
        } as ApiResponse)
      }

      const wallet = await userService.getUserWallet(req.user.userId)

      if (!wallet) {
        return res.status(404).json({
          success: false,
          error: 'Wallet não encontrada',
        } as ApiResponse)
      }

      return res.status(200).json({
        success: true,
        data: { wallet },
      } as ApiResponse)
    } catch (error) {
      return res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : 'Erro ao buscar wallet',
      } as ApiResponse)
    }
  }

  // Get virtual account
  async getVirtualAccount(req: Request, res: Response) {
    try {
      if (!req.user) {
        return res.status(401).json({
          success: false,
          error: 'Não autenticado',
        } as ApiResponse)
      }

      const virtualAccount = await userService.getUserVirtualAccount(
        req.user.userId
      )

      if (!virtualAccount) {
        return res.status(404).json({
          success: false,
          error: 'Conta virtual não encontrada',
        } as ApiResponse)
      }

      return res.status(200).json({
        success: true,
        data: { virtualAccount },
      } as ApiResponse)
    } catch (error) {
      return res.status(500).json({
        success: false,
        error:
          error instanceof Error ? error.message : 'Erro ao buscar conta virtual',
      } as ApiResponse)
    }
  }

  // Get deposit instructions
  async getDepositInstructions(req: Request, res: Response) {
    try {
      if (!req.user) {
        return res.status(401).json({
          success: false,
          error: 'Não autenticado',
        } as ApiResponse)
      }

      const instructions = await userService.getDepositInstructions(
        req.user.userId
      )

      return res.status(200).json({
        success: true,
        data: { instructions },
      } as ApiResponse)
    } catch (error) {
      return res.status(400).json({
        success: false,
        error:
          error instanceof Error
            ? error.message
            : 'Erro ao buscar instruções de depósito',
      } as ApiResponse)
    }
  }

  // Get PIX deposit QR code
  async getPixDeposit(req: Request, res: Response) {
    try {
      if (!req.user) {
        return res.status(401).json({
          success: false,
          error: 'Não autenticado',
        } as ApiResponse)
      }

      console.log(`[PixDeposit] Buscando PIX deposit para user ${req.user.userId}`)

      const pixDeposit = await userService.getPixDeposit(req.user.userId)

      auditService.log(req.user.userId, 'PIX_DEPOSIT_REQUESTED', req)

      return res.status(200).json({
        success: true,
        data: pixDeposit,
      } as ApiResponse)
    } catch (error: any) {
      console.error('[PixDeposit] ERRO:', {
        message: error?.message,
        status: error?.status,
      })

      return res.status(400).json({
        success: false,
        error: error instanceof Error ? error.message : 'Erro ao buscar PIX deposit',
      } as ApiResponse)
    }
  }

  // Create external account (ACH or PIX)
  async createExternalAccount(req: Request, res: Response) {
    try {
      if (!req.user) {
        return res.status(401).json({
          success: false,
          error: 'Não autenticado',
        } as ApiResponse)
      }

      console.log('[ExternalAccount] req.body recebido:', JSON.stringify(req.body, null, 2))

      const validated = externalAccountSchema.parse(req.body)
      console.log('[ExternalAccount] Validação Zod OK:', JSON.stringify(validated, null, 2))

      let accountData: Parameters<typeof userService.addExternalAccount>[1]

      const nameParts = validated.account_owner_name.trim().split(/\s+/)
      const firstName = nameParts[0]
      const lastName = nameParts.slice(1).join(' ') || nameParts[0]

      if (validated.account_type === 'ach') {
        accountData = {
          currency: 'usd',
          account_owner_type: 'individual',
          account_owner_name: validated.account_owner_name,
          first_name: firstName,
          last_name: lastName,
          account_type: 'us',
          bank_name: validated.bank_name,
          account: {
            routing_number: validated.routing_number,
            account_number: validated.account_number,
          },
          address: validated.address,
        }
      } else {
        accountData = {
          currency: 'brl',
          account_owner_type: 'individual',
          account_owner_name: validated.account_owner_name,
          first_name: firstName,
          last_name: lastName,
          account_type: 'pix',
          bank_name: validated.bank_name,
          pix_key: {
            pix_key: validated.pix_key,
            document_number: validated.document_number,
          },
        }
      }

      console.log('[ExternalAccount] Payload para Bridge:', JSON.stringify(accountData, null, 2))

      const account = await userService.addExternalAccount(
        req.user.userId,
        accountData
      )

      console.log('[ExternalAccount] Resposta Bridge (sucesso):', JSON.stringify(account, null, 2))

      auditService.log(req.user.userId, 'EXTERNAL_ACCOUNT_ADDED', req, { account_type: validated.account_type })

      return res.status(201).json({
        success: true,
        data: { account },
        message: 'Conta externa criada com sucesso',
      } as ApiResponse)
    } catch (error: any) {
      console.error('[ExternalAccount] ERRO:', {
        message: error?.message,
        status: error?.status,
      })

      if (error instanceof z.ZodError) {
        return res.status(400).json({
          success: false,
          error: 'Erro de validação',
          message: error.errors[0].message,
        } as ApiResponse)
      }

      return res.status(400).json({
        success: false,
        error: error?.message || 'Erro ao criar conta externa',
      } as ApiResponse)
    }
  }

  // Get external accounts
  async getExternalAccounts(req: Request, res: Response) {
    try {
      if (!req.user) {
        return res.status(401).json({
          success: false,
          error: 'Não autenticado',
        } as ApiResponse)
      }

      const accounts = await userService.getUserExternalAccounts(
        req.user.userId
      )

      return res.status(200).json({
        success: true,
        data: { accounts },
      } as ApiResponse)
    } catch (error) {
      return res.status(500).json({
        success: false,
        error:
          error instanceof Error
            ? error.message
            : 'Erro ao buscar contas bancárias',
      } as ApiResponse)
    }
  }

  // Get transfers history
  async getTransfers(req: Request, res: Response) {
    try {
      if (!req.user) {
        return res.status(401).json({
          success: false,
          error: 'Não autenticado',
        } as ApiResponse)
      }

      const transfers = await userService.getUserTransfers(req.user.userId)

      return res.status(200).json({
        success: true,
        data: { transfers },
      } as ApiResponse)
    } catch (error) {
      return res.status(500).json({
        success: false,
        error:
          error instanceof Error
            ? error.message
            : 'Erro ao buscar transferências',
      } as ApiResponse)
    }
  }

  // Get ToS link
  async getTosLink(req: Request, res: Response) {
    try {
      if (!req.user) {
        return res.status(401).json({
          success: false,
          error: 'Não autenticado',
        } as ApiResponse)
      }

      const result = await userService.getTosLink(req.user.userId)

      return res.status(200).json({
        success: true,
        data: result,
      } as ApiResponse)
    } catch (error) {
      return res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : 'Erro ao buscar link de ToS',
      } as ApiResponse)
    }
  }

  // Sync KYC status + auto-provision
  async syncStatus(req: Request, res: Response) {
    try {
      if (!req.user) {
        return res.status(401).json({
          success: false,
          error: 'Não autenticado',
        } as ApiResponse)
      }

      const result = await userService.syncStatus(req.user.userId)

      return res.status(200).json({
        success: true,
        data: result,
        message: 'Sync completo',
      } as ApiResponse)
    } catch (error) {
      return res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : 'Erro ao sincronizar status',
      } as ApiResponse)
    }
  }

  // Create transfer (Offramp)
  async createTransfer(req: Request, res: Response) {
    try {
      if (!req.user) {
        return res.status(401).json({
          success: false,
          error: 'Não autenticado',
        } as ApiResponse)
      }

      console.log('[Transfer] req.body recebido:', JSON.stringify(req.body, null, 2))

      const validated = transferSchema.parse(req.body)
      console.log('[Transfer] Validação Zod OK:', JSON.stringify(validated, null, 2))

      const transfer = await userService.createUserTransfer(
        req.user.userId,
        validated
      )

      auditService.log(req.user.userId, 'TRANSFER_CREATED', req, {
        amount: validated.amount,
        external_account_id: validated.external_account_id,
      })

      return res.status(201).json({
        success: true,
        data: { transfer },
        message: 'Transferência iniciada com sucesso',
      } as ApiResponse)
    } catch (error: any) {
      console.error('[Transfer] ERRO:', {
        message: error?.message,
        status: error?.status,
      })

      if (error instanceof z.ZodError) {
        return res.status(400).json({
          success: false,
          error: 'Erro de validação',
          message: error.errors[0].message,
        } as ApiResponse)
      }

      return res.status(400).json({
        success: false,
        error: error?.message || 'Erro ao criar transferência',
      } as ApiResponse)
    }
  }
}

export const userController = new UserController()
