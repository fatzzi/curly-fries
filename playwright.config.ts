import { defineConfig, devices } from '@playwright/test';

/**
 * Browser end-to-end tests for the web build (the iPhone version). Chromium stands in for desktop and
 * Android browsers; WebKit with an iPhone profile is the closest free stand-in for iPhone Safari.
 * Run `npm run e2e` (it builds dist-e2e first). The mock Sakai (8787) and the Cloudflare Worker
 * (8788, serving dist-e2e and proxying to the mock) are started automatically.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:8788', trace: 'retain-on-failure' },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 420, height: 860 } },
    },
    { name: 'iphone-webkit', use: { ...devices['iPhone 14'] } },
  ],
  webServer: [
    {
      // IBA-like: only the portal form logs in (POST /direct/session is disabled).
      command: 'npx tsx mock-sakai/server.ts --no-direct-login',
      url: 'http://localhost:8787/portal/xlogin',
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
    {
      command:
        'npx wrangler dev --port 8788 --assets dist-e2e --var ALLOWED_ORIGINS:http://localhost:8787 --var ALLOW_INSECURE_LOCAL:1',
      url: 'http://localhost:8788/',
      reuseExistingServer: !process.env.CI,
      timeout: 180_000,
    },
  ],
});
