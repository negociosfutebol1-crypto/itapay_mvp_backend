import { Request, Response, NextFunction } from 'express'
import { authService } from '../services/auth.service'
import { supabase } from '../config/supabase'
import type { JWTPayload } from '../types'

// Extend Express Request
declare global {
  namespace Express {
    interface Request {
      user?: JWTPayload
    }
  }
}

export const authMiddleware = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const authHeader = req.headers.authorization

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        success: false,
        error: 'Token não fornecido',
      })
    }

    const token = authHeader.substring(7)
    const decoded = authService.verifyToken(token)

    // Check if token was issued before a password change
    if (decoded.iat && decoded.userId) {
      const { data: user } = await supabase
        .from('users')
        .select('password_changed_at')
        .eq('id', decoded.userId)
        .single()

      if (user?.password_changed_at) {
        const passwordChangedEpoch = Math.floor(new Date(user.password_changed_at).getTime() / 1000)
        if (decoded.iat < passwordChangedEpoch) {
          return res.status(401).json({
            success: false,
            error: 'Sessão invalidada. Faça login novamente.',
          })
        }
      }
    }

    req.user = decoded
    next()
  } catch (error) {
    return res.status(401).json({
      success: false,
      error: 'Token inválido ou expirado',
    })
  }
}
