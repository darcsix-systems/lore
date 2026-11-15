import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const devTarget = `http://127.0.0.1:${process.env.LORE_DEV_PORT ?? 3000}`;
const vitePort = process.env.LORE_DEV_VITE_PORT ?? 5173;
const ownOrigins = [`http://127.0.0.1:${vitePort}`, `http://localhost:${vitePort}`];

export default defineConfig({
  root: fileURLToPath(new URL('./src/client', import.meta.url)),
  plugins: [react()],
  build: {
    outDir: fileURLToPath(new URL('./dist/client', import.meta.url)),
    emptyOutDir: true,
    target: 'es2022',
    chunkSizeWarningLimit: 1500,   // Mermaid is large; it loads only for documents that use it
  },
  // Only used by `npm run dev` (scripts/dev.mjs). The server accepts only its own Host and Origin,
  // so the proxy rewrites both to the server's. The login link (`/?t=...`) is proxied too, so the cookie is set.
  server: { proxy: Object.fromEntries(['^/api/', '^/raw/', '^/\\?t='].map(ctx => [ctx, {
    target: devTarget, changeOrigin: true,
    configure: (proxy: any) => proxy.on('proxyReq', (req: any) => { if (ownOrigins.includes(String(req.getHeader('origin')).toLowerCase())) req.setHeader('origin', devTarget); /* any other origin is passed on and refused */ }),
  }])) },
});
