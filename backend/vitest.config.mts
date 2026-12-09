import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { defineConfig } from 'vitest/config'

// Test-only session secret and seed accounts: tests never read the real .env
const testEnv = parseEnv(readFileSync(new URL('./src/tests/fixtures/test.env', import.meta.url), 'utf-8')) as Record<string, string>

export default defineConfig({
  test: {
    pool: 'forks',
    env: { ...testEnv, DB_PATH: ':memory:' },
    setupFiles: ['./src/tests/setup.ts'],
    passWithNoTests: true,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: [
        'src/index.ts',
        'src/app.ts',
        `src/config/**`,
        'src/database/seed/**',
        'src/tests/**',
        `src/models/dto/**`,
        `src/models/entities/**`,
        `src/models/errors/**`,
        `src/notifications/*template*`,
        `src/services/error-service.ts`,
        `src/services/mapper-service.ts`,
        `src/services/date-service.ts`
      ],
    },
  },
})