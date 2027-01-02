import { defineConfig } from 'vite';
import { squeezeAssets } from './tools/squeeze.ts';

export default defineConfig({
  base: './',
  plugins: [squeezeAssets()],
  optimizeDeps: { include: ['three', 'three/webgpu', 'three/tsl'] },
  build: {
    target: 'es2023',
    chunkSizeWarningLimit: 1600,
    assetsInlineLimit: 0,
  },
  server: { host: '127.0.0.1' },
});
