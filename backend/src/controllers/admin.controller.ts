import { Request, Response } from 'express'
import { supabase } from '../config/supabase'
import type { ApiResponse } from '../types'

class AdminController {
  async getAuditLogs(req: Request, res: Response) {
    try {
      if (!req.user) {
        return res.status(401).json({
          success: false,
          error: 'Não autenticado',
        } as ApiResponse)
      }

      // Check if user is admin
      const { data: user } = await supabase
        .from('users')
        .select('is_admin')
        .eq('id', req.user.userId)
        .single()

      if (!user?.is_admin) {
        return res.status(403).json({
          success: false,
          error: 'Acesso negado. Apenas administradores.',
        } as ApiResponse)
      }

      // Parse query params
      const {
        user_id,
        action,
        from,
        to,
        limit: limitParam,
        offset: offsetParam,
      } = req.query

      const limit = Math.min(parseInt(limitParam as string) || 50, 200)
      const offset = parseInt(offsetParam as string) || 0

      // Build query
      let query = supabase
        .from('audit_logs')
        .select('*', { count: 'exact' })
        .order('created_at', { ascending: false })
        .range(offset, offset + limit - 1)

      if (user_id) {
        query = query.eq('user_id', user_id as string)
      }
      if (action) {
        query = query.eq('action', action as string)
      }
      if (from) {
        query = query.gte('created_at', from as string)
      }
      if (to) {
        query = query.lte('created_at', to as string)
      }

      const { data: logs, count, error } = await query

      if (error) {
        throw new Error(`Erro ao buscar audit logs: ${error.message}`)
      }

      return res.status(200).json({
        success: true,
        data: { logs: logs || [], total: count || 0 },
      } as ApiResponse)
    } catch (error) {
      return res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : 'Erro ao buscar audit logs',
      } as ApiResponse)
    }
  }
}

export const adminController = new AdminController()
