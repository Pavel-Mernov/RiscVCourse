import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import manifest from './package.json'
import { compileForBrowser } from '@junoscript/juno-dom/compiler'
import { junoScript } from '../offers_app/junoscript-vite.mjs'

const local = path => fileURLToPath(new URL(path, import.meta.url))

export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/offers-app/' : '/',
  publicDir: command === 'serve' ? local('../client_app/public') : false,
  plugins: [junoScript(compileForBrowser), react({ jsxImportSource: 'juno-react' })],
  resolve: {
    dedupe: Object.keys(manifest.dependencies),
  },
  server: {
    fs: { allow: [local('.'), local('../client_app'), local('../offers_app/src')] },
    proxy: {
      '/api/agent': 'http://localhost:5173',
      '/contest-api': 'http://localhost:5173',
    },
  },
}))
