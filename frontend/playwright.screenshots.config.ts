import { defineConfig, devices } from '@playwright/test'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Screenshots for the home pages in site/ (`npm run screenshots:site`). Not a test suite: the
 * normal config ignores e2e/site/. Uses only the invented testdb books. Finnish formats, so dates
 * show as 14.12.2026 whatever the machine's locale.
 */
const frontendDir = path.dirname(fileURLToPath(import.meta.url))
const uiPort = 15174

export default defineConfig({
  testDir: './e2e/site',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: 'list',
  timeout: 120_000,
  use: {
    ...devices['Desktop Chrome'],
    baseURL: `http://127.0.0.1:${uiPort}`,
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    locale: 'fi-FI',
    launchOptions: { args: ['--lang=fi-FI'], env: { ...process.env, LANG: 'fi_FI.UTF-8', LANGUAGE: 'fi' } },
  },
  projects: [{ name: 'chromium' }],
  webServer: {
    command: `npx vite --host 127.0.0.1 --port ${uiPort} --strictPort`,
    cwd: frontendDir,
    url: `http://127.0.0.1:${uiPort}`,
    timeout: 30_000,
    reuseExistingServer: false,
    env: { ...process.env, TILARI_E2E_NO_API: '1' },
  },
})
