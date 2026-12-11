import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

/**
 * Na GitHub Pages beží appka v podpriečinku s názvom repozitára,
 * napr. https://1kubo11.github.io/moje-financie/. Cesta sa odvodí automaticky.
 */
const repositoryName = process.env.GITHUB_REPOSITORY?.split('/')[1];
const base = process.env.APP_BASE ?? (repositoryName ? `/${repositoryName}/` : '/');

export default defineConfig({
  base,
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/apple-touch-icon.png', 'icons/favicon.svg'],
      manifest: {
        name: 'Moje financie',
        short_name: 'Financie',
        description: 'Prehľad rodinných financií, živnosti, stavby a investícií',
        lang: 'sk',
        start_url: base,
        scope: base,
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#0f172a',
        theme_color: '#0f766e',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // dáta zo Supabase sa necachujú – vždy idú priamo zo servera
        navigateFallback: `${base}index.html`,
      },
    }),
  ],
});
