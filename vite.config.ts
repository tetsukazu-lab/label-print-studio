import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig, type Plugin } from 'vite';
import pkg from './package.json' with { type: 'json' };

// GitHub Pages では /label-print-studio/ の下に置かれる
const base = process.env.BASE_PATH ?? '/label-print-studio/';

/** 通信先を自分自身に限り、利用者のデータを外へ送れないようにする。開発時はHMRのため付けない。 */
const csp = (): Plugin => ({
  name: 'csp',
  apply: 'build',
  transformIndexHtml: () => [{
    tag: 'meta',
    injectTo: 'head-prepend',
    attrs: {
      'http-equiv': 'Content-Security-Policy',
      content: [
        "default-src 'none'", "script-src 'self'", "worker-src 'self' blob:", "style-src 'self' 'unsafe-inline'",
        "img-src 'self' blob: data:", "font-src 'self' blob: data:", "connect-src 'self' blob:", "frame-src blob:",
        "manifest-src 'self'", "base-uri 'none'", "form-action 'none'", "object-src 'none'",
      ].join('; '),
    },
  }],
});

export default defineConfig({
  base,
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  build: { target: 'es2023', chunkSizeWarningLimit: 2000 },
  plugins: [
    react(),
    csp(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['icon.svg'],
      manifest: {
        id: base, start_url: base, scope: base,
        name: 'ラベル印刷スタジオ', short_name: 'ラベル印刷', lang: 'ja',
        description: '普通紙に印刷するラベルを自由に作り、表のデータを差し込んで面付けするアプリ',
        display: 'standalone', theme_color: '#1f4e5f', background_color: '#f4f5f6',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        cacheId: 'label-print-studio',
        globPatterns: ['**/*.{js,css,html,ttf,png,svg}'],
        maximumFileSizeToCacheInBytes: 12 * 1024 * 1024,
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/licenses\.txt$/],
        cleanupOutdatedCaches: true,
      },
    }),
  ],
});
