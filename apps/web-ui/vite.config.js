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
    allowedHosts: ['web-ui', 'localhost', '127.0.0.1', '192.168.64.4'],
    proxy: {
      '/api': {
        target: process.env.VITE_API_HOST || 'http://backend:8010',
        changeOrigin: true,
      },
      '/admin': {
        target: process.env.VITE_API_HOST || 'http://backend:8010',
        changeOrigin: true,
      },
      '/healthz': {
        target: process.env.VITE_API_HOST || 'http://backend:8010',
        changeOrigin: true,
      },
      '/ws': {
        target: process.env.VITE_API_HOST || 'http://backend:8010',
        changeOrigin: true,
        ws: true,
      },
    },
  },
})
