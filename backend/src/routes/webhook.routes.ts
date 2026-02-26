import { Router } from 'express'
import { webhookController } from '../controllers/webhook.controller'

const router = Router()

// Bridge Webhook Endpoint
// ⚠️ NÃO usa auth middleware - webhooks vêm da Bridge
router.post('/bridge', webhookController.bridgeWebhook.bind(webhookController))

export default router
