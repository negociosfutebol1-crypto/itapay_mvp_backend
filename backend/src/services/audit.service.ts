import { Request } from 'express'
import { supabase } from '../config/supabase'

class AuditService {
  log(userId: string | null, action: string, req: Request, metadata?: Record<string, any>): void {
    try {
      const forwarded = req.headers['x-forwarded-for']
      const ip_address = typeof forwarded === 'string'
        ? forwarded.split(',')[0].trim()
        : req.ip || null

      const user_agent = req.headers['user-agent'] || null

      supabase
        .from('audit_logs')
        .insert({
          user_id: userId,
          action,
          ip_address,
          user_agent,
          metadata: metadata || {},
        })
        .then(({ error }) => {
          if (error) {
            console.error(`[Audit] Erro ao registrar ${action}:`, error.message)
          }
        })
    } catch (err) {
      console.error(`[Audit] Falha inesperada ao registrar ${action}:`, err)
    }
  }
}

export const auditService = new AuditService()
