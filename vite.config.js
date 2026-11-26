import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

const backend = `http://127.0.0.1:${process.env.PORT || 3001}`;

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: {
    proxy: {
      // Keep the browser-facing Host so the arena can validate the Origin header.
      '/api': { target: backend, changeOrigin: false },
      '/socket.io': { target: backend, ws: true, changeOrigin: false },
    },
  },
});
