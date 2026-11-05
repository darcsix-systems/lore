import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  root: fileURLToPath(new URL('./src/client', import.meta.url)),
  plugins: [react()],
  build: {
    outDir: fileURLToPath(new URL('./dist/client', import.meta.url)),
    emptyOutDir: true,
    target: 'es2022',
    chunkSizeWarningLimit: 1500,   // Mermaid is large; it loads only for documents that use it
  },
  server: { proxy: { '/api': 'http://127.0.0.1:3000', '/raw': 'http://127.0.0.1:3000' } },
});
