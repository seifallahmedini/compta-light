import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // Invitation links are built from WEB_ORIGIN (port 5173): fail rather than move to 5174.
    strictPort: true,
    proxy: {
      '/api': {
        // 127.0.0.1, not localhost: Node may resolve localhost to ::1 (IPv6) first, while the
        // API listens on IPv4 only; every /api call would then fail on such machines.
        target: process.env.API_URL ?? 'http://127.0.0.1:3000',
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
    },
  },
});
