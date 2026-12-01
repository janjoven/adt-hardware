import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

const apiProxy = process.env.VITE_API_PROXY || 'http://localhost:8000';

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'IRONGRID Hardware POS',
        short_name: 'IRONGRID POS',
        description: 'Offline-capable hardware store point of sale with ERPNext sync',
        theme_color: '#0A2540',
        background_color: '#F2F6FC',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'maskable' },
        ],
      },
      workbox: {
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => /^\/api\/v1\/(items|customers)/.test(url.pathname),
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'api-catalog' },
          },
        ],
      },
    }),
  ],
  server: {
    proxy: { '/api': { target: apiProxy, changeOrigin: true } },
  },
});
