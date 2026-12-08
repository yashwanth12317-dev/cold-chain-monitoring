import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Built files go to static/app and are served by Flask at /welcome and /login.
export default defineConfig({
  plugins: [react()],
  base: '/static/app/',
  build: { outDir: '../static/app', emptyOutDir: true },
  server: { proxy: { '/api': 'http://127.0.0.1:5050', '/login': 'http://127.0.0.1:5050' } },
});
