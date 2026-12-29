import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root: 'web',
  plugins: [react()],
  build: { outDir: '../dist', emptyOutDir: true },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:' + (process.env.PORT ?? 3000),
        configure(proxy) {
          proxy.on('proxyReq', (outgoing, _req, res) => {
            res.once('close', () => {
              if (!res.writableEnded) outgoing.destroy();
            });
          });
        },
      },
    },
  },
});
