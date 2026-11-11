const { defineConfig } = require('@playwright/test')

module.exports = defineConfig({
  testDir: './tests/e2e',
  timeout: 30_000,
  expect: { timeout: 10_000 },
  // Specs share one seeded database: run them serially for determinism.
  fullyParallel: false,
  workers: 1,
  // No retries: specs mutate the shared seeded DB, a retry would fail differently and hide the cause.
  retries: 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:5176',
    headless: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'setup', testMatch: /global\.setup\.js/ },
    {
      name: 'chromium',
      testIgnore: /global\.setup\.js/,
      dependencies: ['setup'],
      use: { storageState: 'tests/e2e/.auth/admin.json' },
    },
  ],
})
