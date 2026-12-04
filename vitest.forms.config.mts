import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'

/** `pnpm forms:pdf`: renders the blank built-in forms into `Tenant Forms/PDF` (scripts/forms/blank-forms.run.ts). */
export default defineConfig({
  resolve: {
    alias: { '@': fileURLToPath(new URL('./', import.meta.url)) },
  },
  oxc: { jsx: { runtime: 'automatic', importSource: 'react' } },
  test: {
    include: ['scripts/forms/**/*.run.ts'],
    environment: 'node',
    testTimeout: 120_000,
  },
})
