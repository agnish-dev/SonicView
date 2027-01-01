import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig({
  server: {
    host: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true
      }
    }
  },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'vendor-react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 30 },
            { name: 'vendor-icons', test: /node_modules[\\/]lucide-react[\\/]/, priority: 20 },
            { name: 'vendor-three', test: /node_modules[\\/](three|@react-three|troika-|camera-controls|three-stdlib|maath|meshline|suspend-react|react-use-measure|zustand)[\\/]/, priority: 10 }
          ]
        }
      }
    }
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: null,
      selfDestroying: true,
      includeAssets: ['favicon.ico', 'apple-touch-icon.png', 'masked-icon.svg', 'dna.png'],
      manifest: {
        name: 'SonicView',
        short_name: 'SonicView',
        description: 'SonicView - Computational Music Intelligence & Free Streaming',
        theme_color: '#0d0b14',
        background_color: '#0d0b14',
        display: 'standalone',
        icons: [
          {
            src: 'dna.png',
            sizes: '512x512',
            type: 'image/png'
          },
          {
            src: 'dna.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable'
          }
        ]
      },
      devOptions: {
        enabled: false
      }
    })
  ],
})
