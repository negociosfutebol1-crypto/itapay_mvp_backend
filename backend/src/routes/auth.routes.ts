import { Router } from 'express'
import { authController } from '../controllers/auth.controller'
import { authMiddleware } from '../middleware/auth.middleware'

const router = Router()

// Public routes
router.post('/register', authController.register.bind(authController))
router.post('/login', authController.login.bind(authController))

// Protected routes
router.get('/me', authMiddleware, authController.me.bind(authController))
router.post(
  '/retry-bridge',
  authMiddleware,
  authController.retryBridge.bind(authController)
)
router.post(
  '/change-password',
  authMiddleware,
  authController.changePassword.bind(authController)
)

export default router
