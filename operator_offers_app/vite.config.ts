import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import manifest from './package.json'

const local = (path: string) => fileURLToPath(new URL(path, import.meta.url))

export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/offers-app/' : '/',
  publicDir: command === 'serve' ? local('../client_app/public') : false,
  plugins: [react({ jsxImportSource: 'juno-react' })],
  resolve: {
    alias: {
      'next/link': local('../offers_app/src/link.tsx'),
      'next/navigation': local('../offers_app/src/browser-navigation.ts'),
    },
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
