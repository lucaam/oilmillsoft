import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5176,
    proxy: {
      '/api': {
        target: process.env.VITE_API_HOST || 'http://localhost:8010',
        changeOrigin: true,
      },
      '/healthz': {
        target: process.env.VITE_API_HOST || 'http://localhost:8010',
        changeOrigin: true,
      },
    },
  },
})
