import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const base = process.env.VERCEL ? '/' : '/synthesizer-soundfont-/';

export default defineConfig({
  base,
  appType: 'mpa',
  build: {
    rollupOptions: {
      input: 'index.source.html',
    },
  },
  plugins: [
    react(),
    {
      name: 'source-index-in-dev',
      configureServer(server) {
        server.middlewares.use((request, _response, next) => {
          const [pathname, query] = (request.url ?? '').split(/(?=\?)/, 2);
          if (pathname === '/' || pathname === base || pathname === `${base}index.html`) {
            request.url = `${base}index.source.html${query ?? ''}`;
          }
          next();
        });
      },
    },
  ],
});
