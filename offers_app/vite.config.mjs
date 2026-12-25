import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { compileJuno } from './junoscript-plugin.mjs'

const local = path => fileURLToPath(new URL(path, import.meta.url))

export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/offers-app/' : '/',
  publicDir: command === 'serve' ? local('../client_app/public') : false,
  plugins: [compileJuno(), react({ jsxImportSource: 'juno-react' })],
  resolve: {
    dedupe: ['juno-react', 'react', 'react-dom', 'jwt-decode'],
  },
  server: {
    fs: { allow: [local('.'), local('../client_app')] },
    proxy: {
      '/api/agent': 'http://localhost:5173',
      '/contest-api': 'http://localhost:5173',
    },
  },
}))
