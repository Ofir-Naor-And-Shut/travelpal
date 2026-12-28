import { defineConfig, loadEnv, mergeConfig } from 'vite'
import base from './vite.config.js'

// Never inherit the regular project's .env.local, including the flight proxy.
// A separate, fixed origin keeps browser accounts and offline trips separate.
export default defineConfig(() => {
  const envDir = '.staging'
  const { STAGING_PUBLISHABLE_KEY: key } = loadEnv('staging', envDir, 'STAGING_')
  if (!key?.startsWith('sb_publishable_')) {
    throw new Error('Set STAGING_PUBLISHABLE_KEY in .staging/.env.local using TravelPal-Staging → Settings → API Keys.')
  }
  return mergeConfig(base, {
    envDir,
    server: { host: '127.0.0.1', port: 5187, strictPort: true },
    define: {
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify('https://oeibpgnyxptcvqxlcory.supabase.co'),
      'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify(key),
      'import.meta.env.VITE_SITE_URL': JSON.stringify('http://127.0.0.1:5187'),
      'import.meta.env.VITE_GOOGLE_SIGN_IN': JSON.stringify('false'),
      'import.meta.env.VITE_PLANNING_ENABLED': JSON.stringify('true'),
    },
  })
})
