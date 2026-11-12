import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react({ jsxImportSource: '@emotion/react' })],
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.js'],
    include: ['src/**/*.test.{js,jsx}'],
    css: false,
  },
  server: {
    port: 5176,
    // Extra hosts (LAN IP of the dev machine) via VITE_ALLOWED_HOSTS=192.168.1.10,frantoio.lan
    allowedHosts: ['web-ui', 'localhost', '127.0.0.1', ...(process.env.VITE_ALLOWED_HOSTS ?? '192.168.64.4').split(',').filter(Boolean)],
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
