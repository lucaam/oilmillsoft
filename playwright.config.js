const { defineConfig, devices } = require('@playwright/test')

// Projects selected by E2E_PROJECTS (comma-separated).  An empty value or the absence of the
// variable means "all standard projects" (setup + chromium + tablet + phone).
// The "fresh" project runs only when E2E_FRESH=1: it needs a truly empty database.
const SELECTED = process.env.E2E_PROJECTS ? process.env.E2E_PROJECTS.split(',').map((s) => s.trim()) : null
const FRESH = process.env.E2E_FRESH === '1'

function include(name) {
  return !SELECTED || SELECTED.includes(name)
}

// PWA mode, only when E2E_PROJECTS names "pwa": the pwa projects need the PWA stack (Caddy,
// production web-ui, push-sink), never part of a standard run; the standard "setup"
// (http://web-ui:5176) is skipped because the dev server does not run there.
const PWA_ONLY = Boolean(SELECTED && SELECTED.includes('pwa'))

// The pwa projects run the full Chromium (channel 'chromium', the new headless mode): the
// default headless shell has no notifications, so the permission stays denied and
// showNotification fails. The certificate of the stack's local CA is accepted with
// --ignore-certificate-errors, which keeps the origin a secure context for the service worker.
const PWA_BROWSER = { channel: 'chromium', launchOptions: { args: ['--ignore-certificate-errors'] } }

// Auth files written by the "setup" project (one per seeded role).
const AUTH = (role) => `tests/e2e/.auth/${role}.json`

module.exports = defineConfig({
  testDir: './tests/e2e',
  timeout: 30_000,
  expect: { timeout: 10_000 },
  // Specs share one seeded database: run them serially for determinism.
  fullyParallel: false,
  workers: 1,
  // No retries in the shared DB: a retry would run in a different state.
  retries: 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:5176',
    // getByTestId('x') reads the app's data-test-subj
    testIdAttribute: 'data-test-subj',
    headless: true,
    // Traces are kept on failure (retries=0, so the only run is always the "first").
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    // ── Setup: log in once per role, write storage state files ─────────────────────────────
    // Skipped in fresh mode (no users) and in pwa-only mode (web-ui:5176 not running).
    // The pwa project has its own pwa-setup.
    ...(FRESH || PWA_ONLY ? [] : [{ name: 'setup', testMatch: /global\.setup\.js/ }]),

    // ── Main suite: desktop 1440×900 ───────────────────────────────────────────────────────
    ...((!FRESH) && include('chromium') ? [{
      name: 'chromium',
      // pwa/ specs need Caddy+HTTPS+SW: they never run in the standard projects.
      testIgnore: [/global\.setup\.js/, /first-run-real\.spec\.js/, /\/pwa\//],
      dependencies: ['setup'],
      // Exclude @tablet/@phone tests: those are viewport-specific and run in the tablet/phone projects.
      grepInvert: /@tablet|@phone/,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
        // Default identity is the superuser so that superuser-only pages (AdminPage) work
        // without an explicit loginAs call.  Per-test roles are set via loginAs().
        storageState: AUTH('superuser'),
      },
    }] : []),

    // ── Tablet: 1280×800, touch enabled ───────────────────────────────────────────────────
    // Runs only tests whose title contains "@tablet".
    ...((!FRESH) && include('tablet') ? [{
      name: 'tablet',
      testIgnore: [/global\.setup\.js/, /first-run-real\.spec\.js/, /\/pwa\//],
      dependencies: ['setup'],
      grep: /@tablet/,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 800 },
        hasTouch: true,
        storageState: AUTH('superuser'),
      },
    }] : []),

    // ── Phone: Pixel 7 ────────────────────────────────────────────────────────────────────
    // Runs only tests whose title contains "@phone".
    ...((!FRESH) && include('phone') ? [{
      name: 'phone',
      testIgnore: [/global\.setup\.js/, /first-run-real\.spec\.js/, /\/pwa\//],
      dependencies: ['setup'],
      grep: /@phone/,
      use: {
        ...devices['Pixel 7'],
        storageState: AUTH('superuser'),
      },
    }] : []),

    // ── PWA: production build behind Caddy (HTTPS, service workers) ────────────────────
    // Requires the PWA stack overlay (dev/e2e/pwa.compose.yml).
    // Run with: E2E_PROJECTS=pwa dev/e2e/run.sh
    // The pwa-setup project writes auth files for https://pwa.e2e.
    ...((!FRESH) && PWA_ONLY ? [{
      name: 'pwa-setup',
      testMatch: /pwa\/pwa\.setup\.js/,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
        baseURL: 'https://pwa.e2e',
        // the API requests from Node do not know the stack's local CA
        ignoreHTTPSErrors: true,
        ...PWA_BROWSER,
        serviceWorkers: 'allow',
        storageState: { cookies: [], origins: [] },
      },
    }] : []),

    ...((!FRESH) && PWA_ONLY ? [{
      name: 'pwa',
      testMatch: /pwa\/.*\.spec\.js/,
      dependencies: ['pwa-setup'],
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
        baseURL: 'https://pwa.e2e',
        // the API requests from Node do not know the stack's local CA
        ignoreHTTPSErrors: true,
        ...PWA_BROWSER,
        serviceWorkers: 'allow',
        // pwa-setup writes auth files for https://pwa.e2e (different from the standard
        // .auth/ files which are for http://web-ui:5176).
        storageState: AUTH('pwa-admin'),
      },
    }] : []),

    // ── Fresh: first real run on an empty database ─────────────────────────────────────────
    // Enabled only when E2E_FRESH=1 (the stack is started without seed and superuser).
    ...(FRESH ? [{
      name: 'fresh',
      testMatch: /first-run-real\.spec\.js/,
      // No auth dependency: the database is empty, no users exist yet.
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
        storageState: { cookies: [], origins: [] },
      },
    }] : []),
  ],
})
