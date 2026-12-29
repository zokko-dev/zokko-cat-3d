import { defineConfig } from 'vite';

/** 開発サーバーをいくつか同時に動かせるよう、名前（KIJI_DEV）ごとに、まとめた依存の置き場を分ける */
const name = process.env.KIJI_DEV;

export default defineConfig({
  base: './',
  cacheDir: name ? `node_modules/.vite-${name}` : 'node_modules/.vite',
  optimizeDeps: { include: ['three', 'three/webgpu', 'three/tsl'] },
  build: {
    target: 'es2023',
    chunkSizeWarningLimit: 1600,
    assetsInlineLimit: 0,
  },
  server: { host: '127.0.0.1' },
});
