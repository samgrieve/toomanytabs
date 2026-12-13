import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const SERVER = process.env.TOOMANYTABS_SERVER ?? 'http://localhost:8787';

export default defineConfig({
  root: 'src/client',
  publicDir: false,
  plugins: [react()],
  build: {
    outDir: '../../dist/client',
    emptyOutDir: true,
    chunkSizeWarningLimit: 1200,
  },
  server: {
    port: 5173,
    proxy: {
      '/api': SERVER,
      '/ws': { target: SERVER.replace(/^http/, 'ws'), ws: true },
    },
  },
});
