import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build, preview } from 'vite'
import { localConfig } from './local-config.mjs'

const { status } = localConfig()
process.env.VITE_SUPABASE_URL = status.API_URL
process.env.VITE_SUPABASE_ANON_KEY = status.ANON_KEY
process.env.VITE_SUPABASE_PUBLISHABLE_KEY = status.ANON_KEY

const outDir = await mkdtemp(join(tmpdir(), 'cias-production-'))
let server
try {
  const config = { build: { outDir } }
  await build({ ...config, mode: 'production' })
  server = await preview({ ...config, preview: { host: '127.0.0.1', port: 0, strictPort: true } })
  const address = server.httpServer.address()
  const app = `http://127.0.0.1:${address.port}`
  console.log(`Checking the production build at ${app}`)
  for (const test of ['route-authorization', 'simulator-employee', 'accomplishments']) {
    const child = spawn(process.execPath, [`tests/${test}-browser.mjs`], {
      env: { ...process.env, CIAS_APP_URL: app },
      stdio: 'inherit',
    })
    const [code, signal] = await once(child, 'exit')
    if (code !== 0) throw new Error(`${test} browser checks exited with ${signal ?? code}`)
  }
} finally {
  try {
    await server?.close()
  } finally {
    await rm(outDir, { recursive: true, force: true })
  }
}
