import { Router } from 'express'
import { adminController } from '../controllers/admin.controller'
import { authMiddleware } from '../middleware/auth.middleware'

const router = Router()

router.get('/audit-logs', authMiddleware, adminController.getAuditLogs.bind(adminController))

export default router
