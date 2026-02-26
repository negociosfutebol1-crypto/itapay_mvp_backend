import express from 'express'
import cors from 'cors'
import { config } from './config'
import authRoutes from './routes/auth.routes'
import userRoutes from './routes/user.routes'
import webhookRoutes from './routes/webhook.routes'  // ✅ NOVO
import pinRoutes from './routes/pin.routes'
import adminRoutes from './routes/admin.routes'
 
const app = express()

// Middleware
app.use(cors({
  origin: config.frontend.url,
  credentials: true,
}))
app.use(express.json())
app.use(express.urlencoded({ extended: true }))

// Health check
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    environment: config.nodeEnv,
  })
})

// API routes
app.use('/api/auth', authRoutes)
app.use('/api/user', userRoutes)
app.use('/api/webhooks', webhookRoutes)  // ✅ NOVO
app.use('/api/pin', pinRoutes)
app.use('/api/admin', adminRoutes)

// Root
app.get('/', (req, res) => {
  res.json({
    name: 'ItaPay Backend API',
    version: '1.0.0',
    status: 'running',
    endpoints: {
      health: '/health',
      auth: '/api/auth',
      user: '/api/user',
      webhooks: '/api/webhooks',  // ✅ NOVO
      pin: '/api/pin',
      admin: '/api/admin',
    },
  })
})

// 404
app.use((req, res) => {
  res.status(404).json({
    success: false,
    error: 'Endpoint não encontrado',
  })
})

// Error handler
app.use((error: Error, req: express.Request, res: express.Response, next: express.NextFunction) => {
  console.error('Erro:', error)
  res.status(500).json({
    success: false,
    error: 'Erro interno do servidor',
    message: config.nodeEnv === 'development' ? error.message : undefined,
  })
})

// Start server
const PORT = config.port

app.listen(PORT, () => {
  console.log(`\n🚀 ItaPay Backend API`)
  console.log(`📍 Rodando na porta ${PORT}`)
  console.log(`🌍 Ambiente: ${config.nodeEnv}`)
  console.log(`🔗 http://localhost:${PORT}`)
  console.log(`❤️  Health: http://localhost:${PORT}/health`)
  console.log(`📨 Webhooks: http://localhost:${PORT}/api/webhooks/bridge\n`)  // ✅ NOVO
})

export default app
