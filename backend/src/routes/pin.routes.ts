import { Router } from 'express'
import { pinController } from '../controllers/pin.controller'
import { authMiddleware } from '../middleware/auth.middleware'

const router = Router()

// All routes require authentication
router.use(authMiddleware)

router.get('/status', pinController.getStatus.bind(pinController))
router.post('/create', pinController.create.bind(pinController))
router.post('/verify', pinController.verify.bind(pinController))
router.post('/reset-request', pinController.requestReset.bind(pinController))
router.post('/reset', pinController.reset.bind(pinController))

export default router
