import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { gerarIcones } from './scripts/gerar-icones.mjs'

export default defineConfig({
  plugins: [react(), gerarIcones()],
  server: {
    port: 5173,
    strictPort: false,
    proxy: {
      '/api': {
        target: 'http://localhost:8000',
        changeOrigin: true,
      }
    }
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
    rollupOptions: {
      output: {
        manualChunks: {
          'leaflet': ['leaflet', 'react-leaflet'],
          'charts': ['recharts'],
        }
      }
    }
  }
})
