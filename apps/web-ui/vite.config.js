import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5176,
    allowedHosts: ['web-ui', 'localhost', '127.0.0.1'],
    proxy: {
      '/api': {
        target: process.env.VITE_API_HOST || 'http://backend:8000',
        changeOrigin: true,
      },
      '/admin': {
        target: process.env.VITE_API_HOST || 'http://backend:8000',
        changeOrigin: true,
      },
      '/healthz': {
        target: process.env.VITE_API_HOST || 'http://backend:8000',
        changeOrigin: true,
      },
      '/ws': {
        target: process.env.VITE_API_HOST || 'http://backend:8000',
        changeOrigin: true,
        ws: true,
      },
    },
  },
})
