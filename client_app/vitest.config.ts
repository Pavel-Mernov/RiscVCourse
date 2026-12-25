import { defineConfig } from 'vitest/config'
import { compileJuno } from '../offers_app/junoscript-plugin.mjs'

export default defineConfig({
  plugins: [compileJuno()],
  resolve: { dedupe: ['react', 'react-dom', '@mui/material', '@emotion/react', '@emotion/styled'] },
  test: {
    // Transform UI packages from the sibling apps so they share the test renderer's React.
    server: { deps: { inline: [/juno-/] } },
    pool: 'threads',
    include: ['src/**/*.test.{ts,tsx}'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.d.ts', 'src/**/*.test.{ts,tsx}', 'src/components/test/**'],
      reporter: ['text', 'html', 'lcov'],
    },
  },
})
