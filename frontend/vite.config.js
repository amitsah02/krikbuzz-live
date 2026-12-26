import { readFileSync } from "node:fs"
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, loadEnv } from 'vite'
import process from 'node:process'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  const api = env.VITE_API_URL || 'http://localhost:5000'
  const ws = env.VITE_WS_URL || 'ws://localhost:5000'
  return {
    plugins: [react(), tailwindcss(), {
      name: "match-shell", apply: "build",
      generateBundle(_, bundle) {
        const assets = Object.keys(bundle).filter(name => name.startsWith("assets/")).map(name => "/" + name)
        const worker = readFileSync("worker.js", "utf8").replace("__ASSETS__", JSON.stringify(assets))
        this.emitFile({ type: "asset", fileName: "sw.js", source: worker })
      },
    }],
    server: { proxy: { '/api': { target: api, changeOrigin: true }, '/ws': { target: ws, ws: true, changeOrigin: true } } },
    test: { environment: 'jsdom', setupFiles: ['./src/tests/setup.js'], globals: true },
  }
})
