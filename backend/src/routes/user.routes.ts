import { Router } from 'express'
import { userController } from '../controllers/user.controller'
import { authMiddleware } from '../middleware/auth.middleware'
import { bridgeService } from '../services/bridge.service'

const router = Router()

// All routes protected
router.use(authMiddleware)

// Exchange rates (Bridge API proxy)
router.get('/exchange-rates', async (req, res) => {
  try {
    const from = (req.query.from as string) || 'usd'
    const to = (req.query.to as string) || 'brl'
    const rates = await bridgeService.getExchangeRates(from, to)
    res.json({ data: rates })
  } catch (error: any) {
    console.error('[Exchange Rates] Error:', error.message)
    res.status(error.status || 500).json({
      success: false,
      error: 'Nao foi possivel buscar as taxas de cambio. Tente novamente.',
    })
  }
})

router.get('/profile', userController.getProfile.bind(userController))
router.post(
  '/onboarding/complete',
  userController.completeOnboarding.bind(userController)
)
router.get('/wallet', userController.getWallet.bind(userController))
router.get(
  '/virtual-account',
  userController.getVirtualAccount.bind(userController)
)
router.get(
  '/deposit-instructions',
  userController.getDepositInstructions.bind(userController)
)
router.get(
  '/pix-deposit',
  userController.getPixDeposit.bind(userController)
)
router.get('/tos-link', userController.getTosLink.bind(userController))
router.post(
  '/sync-status',
  userController.syncStatus.bind(userController)
)
router.get(
  '/external-accounts',
  userController.getExternalAccounts.bind(userController)
)
router.post(
  '/external-accounts',
  userController.createExternalAccount.bind(userController)
)
router.get(
  '/transfers',
  userController.getTransfers.bind(userController)
)
router.post(
  '/transfer',
  userController.createTransfer.bind(userController)
)

export default router
