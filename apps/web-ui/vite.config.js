import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import navIt from './src/locales/it/nav.json' with { type: 'json' }

const here = (path) => fileURLToPath(new URL(path, import.meta.url))
const BRAND = { primary: '#a95a18', background: '#f8edd8' }
// Just above the biggest chunk of the build (index-*.js, 1.6 MB).
const MAX_PRECACHED_FILE_BYTES = 2 * 1024 * 1024
const PRECACHE_BUDGET_BYTES = 15 * 1000 * 1000

// Fails the build when the app shell would make the device download more than the budget.
function precacheBudget(entries) {
  const total = entries.reduce((sum, entry) => sum + (entry.size ?? 0), 0)
  const megabytes = (bytes) => (bytes / 1e6).toFixed(2)
  console.log(`PWA precache: ${entries.length} entries, ${megabytes(total)} MB (budget ${megabytes(PRECACHE_BUDGET_BYTES)} MB)`)
  if (total > PRECACHE_BUDGET_BYTES) {
    throw new Error(`PWA precache of ${megabytes(total)} MB is over the budget of ${megabytes(PRECACHE_BUDGET_BYTES)} MB`)
  }
  return { manifest: entries, warnings: [] }
}

const shortcut = (id) => ({ name: navIt.nav[id], url: `/${id}` })

// Icons from the olive leaf of the design system, generated at build time into dist/icons/.
const ICON_NAMES = {
  transparent: (size) => `icon-${size}.png`,
  maskable: (size) => `icon-maskable-${size}.png`,
  apple: (size) => `apple-touch-icon-${size}.png`,
}
const iconPreset = {
  // 96: the notification badge (Android keeps only its alpha channel)
  transparent: { sizes: [96, 192, 512], padding: 0.05, favicons: [[48, 'favicon.ico']] },
  // the generator's default margin, on a full background: only the leaf tips (3 % of it) cross the
  // 80 % safe circle, none the circle inscribed in the icon
  maskable: { sizes: [192, 512], padding: 0.3, resizeOptions: { background: BRAND.background, fit: 'contain' } },
  apple: { sizes: [180], padding: 0.2, resizeOptions: { background: BRAND.background, fit: 'contain' } },
  assetName: (type, size) => ICON_NAMES[type](size.width),
}
const manifestIcon = (type, purpose) => (size) => ({ src: `/icons/${ICON_NAMES[type](size)}`, sizes: `${size}x${size}`, type: 'image/png', purpose })
// the launcher icons: the 96 one is only the badge
const manifestIcons = [
  ...[192, 512].map(manifestIcon('transparent', 'any')),
  ...iconPreset.maskable.sizes.map(manifestIcon('maskable', 'maskable')),
]

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      // vitest imports the service worker and its virtual modules as they are, with no icons to draw
      disable: Boolean(process.env.VITEST),
      strategies: 'injectManifest',
      srcDir: 'src/sw',
      filename: 'sw.js',
      registerType: 'prompt',
      injectRegister: false,
      manifest: {
        id: '/',
        name: 'OilMill',
        short_name: 'OilMill',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        lang: 'it',
        theme_color: BRAND.primary,
        background_color: BRAND.background,
        icons: manifestIcons,
        shortcuts: [shortcut('queue'), shortcut('weighings'), shortcut('tablet_customers')],
      },
      pwaAssets: {
        disabled: Boolean(process.env.VITEST),
        image: 'src/ui/assets/leaf-olive.svg',
        preset: iconPreset,
        // the head links are in index.html: the SVG favicon is the leaf itself
        includeHtmlHeadLinks: false,
        injectThemeColor: false,
        integration: { publicDir: here('./src/ui/assets'), outDir: here('./dist/icons'), baseUrl: '/icons/' },
      },
      injectManifest: {
        globPatterns: ['index.html', 'assets/**/*.{js,css,woff2,svg,png}', 'icons/*.{png,ico}'],
        maximumFileSizeToCacheInBytes: MAX_PRECACHED_FILE_BYTES,
        manifestTransforms: [precacheBudget],
      },
      // the development worker has no navigation fallback (src/sw/sw.js): Vite serves the pages
      devOptions: { enabled: true, type: 'module' },
    }),
  ],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.js'],
    include: ['src/**/*.test.{js,jsx}'],
    css: false,
    // the runner's clock in a zone far from the mill's (UTC+14, Rome UTC+1/+2): for half the day
    // its local date is not the mill's, so a test that counts days from the local clock instead
    // of millToday() fails on every run, not only in the hour before midnight UTC
    env: { TZ: 'Pacific/Kiritimati' },
    // jsdom workers are heavy: one per core loaded the machine past its cores and made the
    // tests that wait for the screen (findBy, waitFor) time out at random. Half the cores.
    maxWorkers: '50%',
  },
  // the dev server scans every page at start: the lazy routes no longer bring new dependencies
  // after the first load, whose re-optimization left two copies of React in an open page
  // (the first E2E test on a fresh stack, "Invalid hook call"). The service worker (workbox-*,
  // built by injectManifest) and the tests stay out; workbox-window comes from the plugin's virtual
// register module, which the scan does not read.
  optimizeDeps: {
    entries: ['index.html', 'src/**/*.{js,jsx}', '!src/sw/**', '!src/test/**', '!src/**/__tests__/**'],
    include: ['workbox-window'],
  },
  server: {
    port: 5176,
    // Extra hosts (LAN IP of the dev machine) via VITE_ALLOWED_HOSTS=192.168.1.10,frantoio.lan
    allowedHosts: ['web-ui', 'localhost', '127.0.0.1', ...(process.env.VITE_ALLOWED_HOSTS ?? '').split(',').filter(Boolean)],
    // xfwd: forward the original host/proto so the backend builds public links and QR codes
    // for the address the user typed (not the internal backend:8010).
    // Keys are path prefixes: the Django admin is '/admin/' with the slash, or the app's own
    // /administration page would be sent to the backend (404 on every reload).
    proxy: Object.fromEntries(['/api', '/admin/', '/healthz', '/media', '/ws'].map((path) => [path, {
      target: process.env.VITE_API_HOST || 'http://backend:8010',
      changeOrigin: true,
      xfwd: true,
      ...(path === '/ws' ? { ws: true } : {}),
    }])),
  },
})
