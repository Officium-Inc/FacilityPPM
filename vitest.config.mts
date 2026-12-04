import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  resolve: {
    alias: { '@': fileURLToPath(new URL('./', import.meta.url)) },
  },
  // tsconfig.json keeps `jsx: preserve` for Next.js; tests that render .tsx (PDF layouts) need a JSX transform
  oxc: { jsx: { runtime: 'automatic', importSource: 'react' } },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
})
