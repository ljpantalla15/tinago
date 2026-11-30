import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { VitePWA } from 'vite-plugin-pwa';

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    react(),
    // BUILD_PLAN.md section 6. registerType 'prompt': the app asks before it updates, so a reload never lands mid-encoding.
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['naga-logo.svg', 'icons/apple-touch-icon.png'],
      manifest: {
        name: 'Barangay Tinago Health Center',
        short_name: 'BHC Tinago',
        description: 'Resident profiling and masterlist system',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        scope: '/',
        theme_color: '#13307F',
        background_color: '#FFFFFF',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // App shell: precached at install.
        // Only the Latin font files are cached; the other Google Sans subsets load on demand.
        globPatterns: ['assets/*.{js,css}', '*.{html,svg,webmanifest}', 'icons/*.png', 'assets/google-sans-latin-*.woff2', 'assets/google-sans-latin-ext-*.woff2'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//],
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          // Code lists: show the cached copy, refresh in the background.
          { urlPattern: ({ url }) => url.pathname === '/api/lookups', handler: 'StaleWhileRevalidate', options: { cacheName: 'lookups' } },
          // Login and every other auth call: network only, never cached.
          { urlPattern: ({ url }) => url.pathname.startsWith('/api/auth/'), handler: 'NetworkOnly' },
          // Resident and household data is not cached by the service worker. Dexie owns it (section 7).
        ],
      },
    }),
  ],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, 'src') } },
  test: {
    include: ['src/**/*.test.js'],
    environment: 'node',
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
});
