import dotenv from 'dotenv'

dotenv.config()

export const config = {
  port: process.env.PORT || 3001,
  nodeEnv: process.env.NODE_ENV || 'development',
  
  jwt: {
    secret: process.env.JWT_SECRET || 'change-this-in-production',
    expiresIn: '1h',
  },
  
  supabase: {
    url: process.env.SUPABASE_URL || '',
    serviceKey: process.env.SUPABASE_SERVICE_KEY || '',
  },
  
  bridge: {
    apiKey: process.env.BRIDGE_API_KEY || '',
    apiUrl: process.env.BRIDGE_API_URL || 'https://api.bridge.xyz',
  },
  
  frontend: {
    url: process.env.FRONTEND_URL || 'http://localhost:3000',
  },
}

// Validate critical env vars
const required = ['SUPABASE_URL', 'SUPABASE_SERVICE_KEY', 'BRIDGE_API_KEY', 'JWT_SECRET']

for (const key of required) {
  if (!process.env[key]) {
    console.warn(`⚠️  ${key} não configurado`)
  }
}
