import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// One place for local ports: apps/api/.env. PORT is the API's, WEB_ORIGIN the web app's (the
// invitation links are built from it). Change them there if 3000 or 5173 are taken.
const apiEnv = loadEnv('', fileURLToPath(new URL('../api', import.meta.url)), '');
const apiPort = apiEnv.PORT || '3000';
const webPort = Number(new URL(apiEnv.WEB_ORIGIN || 'http://localhost:5173').port || 5173);

export default defineConfig({
  plugins: [react()],
  server: {
    port: webPort,
    // Fail rather than move to another port: invitation links point to WEB_ORIGIN.
    strictPort: true,
    proxy: {
      '/api': {
        // 127.0.0.1, not localhost: Node may resolve localhost to ::1 (IPv6) first, while the
        // API listens on IPv4 only; every /api call would then fail on such machines.
        target: process.env.API_URL ?? `http://127.0.0.1:${apiPort}`,
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
    },
  },
});
