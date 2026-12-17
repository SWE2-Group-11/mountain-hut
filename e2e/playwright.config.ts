import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseEnv } from 'node:util';
import { defineConfig, devices } from '@playwright/test';
import { BACKEND_DB } from './tests/helpers/backend-db';

// Test-only session secret and seed accounts, shared with the backend tests: never the real .env
const testEnv = parseEnv(readFileSync(path.join(__dirname, '../backend/src/tests/fixtures/test.env'), 'utf-8')) as Record<string, string>;

export default defineConfig({
  testDir: './tests',
  globalTeardown: './global-teardown.ts',
  // Every spec works on its own days and data (see tests/helpers.ts), so tests run in parallel on the shared backend
  fullyParallel: true,
  retries: 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://localhost:5173',
    trace: 'on-first-retry',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      // Mailpit catches the emails sent by the backend (SMTP 1025, API on 8025). An instance
      // already running (e.g. started with the README command) is reused: the tests never clear its inbox.
      // The container started here is removed by global-teardown.ts.
      command: 'docker run --rm --name e2e-mailpit -p 1025:1025 -p 8025:8025 axllent/mailpit:v1.27.0',
      url: 'http://localhost:8025/readyz',
      reuseExistingServer: true,
    },
    {
      // Backend on a database file of this run in the temporary folder, reset and seeded at start with the fixed
      // test data (SEED_MODE=fixed). A file, not in memory: the specs write there the data no endpoint can create.
      // Never reused: a backend already running on port 3000 would be using the real
      // database file (backend/src/data/database.sqlite), so the run stops instead.
      command: 'npx tsx src/index.ts',
      cwd: '../backend',
      env: { ...testEnv, RESET_DB: 'true', DB_PATH: BACKEND_DB, PORT: '3000', SMTP_HOST: 'localhost', SMTP_PORT: '1025' },
      port: 3000,
      reuseExistingServer: false,
    },
    {
      // Frontend dev server; Vite proxies /api to the backend on port 3000
      command: 'npm run dev -- --port 5173 --strictPort',
      cwd: '../frontend',
      url: 'http://localhost:5173',
      reuseExistingServer: !process.env.CI,
    },
  ],
});
