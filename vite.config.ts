import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  plugins: [vue()],
  build: {
    rollupOptions: {
      output: {
        // Pages split per route (pages/index.ts); the shared Miuix widgets every page draws travel as one chunk
        // rather than a dozen tiny requests. The dock and its glass maps stay with the tabbed page that uses them.
        manualChunks(id) {
          if (/node_modules[\\/](@vue|vue)[\\/]/.test(id)) return 'vue';
          if (/[\\/]src[\\/]ui[\\/]/.test(id) && !/FloatingDock|NavigationBar|[\\/]glass[\\/]/.test(id)) return 'ui';
        },
      },
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: { '/api': { target: 'http://127.0.0.1:8787', changeOrigin: true } },
  },
});
