import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';
import { devContentApiPlugin } from './vite-plugins/devContentApiPlugin';

export default defineConfig({
  plugins: [devContentApiPlugin()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    port: 5173,
    open: false,
  },
  build: {
    rollupOptions: {
      input: fileURLToPath(new URL('./index.html', import.meta.url)),
      output: {
        manualChunks: {
          phaser: ['phaser'],
        },
      },
    },
  },
});
