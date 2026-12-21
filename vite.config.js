import { fileURLToPath } from 'node:url'
import { defineConfig, loadEnv } from 'vite'
import { lookupFlight } from './supabase/functions/_shared/flights.js'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// Local development needs no cloud deployment. Only the availability flag
// reaches the client; production calls the authenticated Edge Function.
function localFlights() {
  let key
  return {
    name: 'travelpal-flight-lookup',
    config(_, { mode, command }) {
      if (command === 'serve' && mode !== 'staging') key = loadEnv(mode, process.cwd(), 'RAPIDAPI_KEY').RAPIDAPI_KEY
      return { define: { 'import.meta.env.LOCAL_FLIGHTS': Boolean(key) } }
    },
    configureServer(server) {
      if (!key) return
      server.middlewares.use('/api/flight-lookup', async (req, res) => {
        const { host, origin } = req.headers
        if (req.method !== 'POST' || !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host) ||
            origin !== `http://${host}` || !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)) {
          res.writeHead(403).end()
          return
        }
        let body = ''
        for await (const chunk of req) {
          body += chunk
          if (body.length > 512) return res.writeHead(413).end()
        }
        let query
        try { query = JSON.parse(body) } catch { return res.writeHead(400).end() }
        const result = await lookupFlight(query, key)
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
        res.end(JSON.stringify(result))
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), localFlights()],
  resolve: {
    alias: {
      // jspdf lazily `import()`s canvg from `addSvgAsImage`, which this app
      // never calls, and npm does not install that optional dependency. Vite 8
      // fails on the unresolvable specifier — in the dev server's import
      // analysis as well as the build — so point it at a local stub. An alias
      // (rather than marking it external) is what covers both. See
      // src/lib/canvg-stub.js.
      canvg: fileURLToPath(new URL('./src/lib/canvg-stub.js', import.meta.url)),
    },
  },
  // Honour a PORT handed in by the environment (e.g. the preview launcher),
  // falling back to Vite's usual default for a plain `npm run dev`.
  server: {
    port: Number(process.env.PORT) || 5173,
    // A stray .venv (unrelated Python virtualenv, not part of this project)
    // sits in the repo root; watching its locked python.exe crashes the dev
    // server on Windows with an unhandled EBUSY.
    watch: {
      ignored: ['**/.venv/**'],
    },
  },
})
