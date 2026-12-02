import { defineConfig, type Plugin } from 'vite';

/** Dev server only: send Split's app paths to its page, as the Worker does in production. */
const splitAppPaths = (): Plugin => ({
  name: 'split-app-paths',
  configureServer(server) {
    server.middlewares.use((req, _res, next) => {
      const path = (req.url ?? '').split('?')[0]!;
      if (path === '/privacy') req.url = '/privacy/index.html';
      else if (path === '/split' || path.startsWith('/g/')) req.url = '/split/index.html';
      next();
    });
  },
  configurePreviewServer(server) {
    server.middlewares.use((req, _res, next) => {
      const path = (req.url ?? '').split('?')[0]!;
      if (path === '/privacy') req.url = '/privacy/index.html';
      else if (path === '/split' || path.startsWith('/g/')) req.url = '/split/index.html';
      next();
    });
  },
});
import { resolve } from 'node:path';
import { readdirSync } from 'node:fs';

// Generated guide pages (scripts/build-guides.mjs)
const guideInputs = Object.fromEntries(
  readdirSync(resolve(__dirname, 'guides')).map((slug) => [`guide-${slug}`, resolve(__dirname, 'guides', slug, 'index.html')]),
);

export default defineConfig({
  plugins: [splitAppPaths()],
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        split: resolve(__dirname, 'split/index.html'),
        notFound: resolve(__dirname, '404.html'),
        stats: resolve(__dirname, 'stats/index.html'),
        privacy: resolve(__dirname, 'privacy/index.html'),
        qr: resolve(__dirname, 'qr/index.html'),
        qrWifi: resolve(__dirname, 'qr/wifi/index.html'),
        ...guideInputs,
        styleguide: resolve(__dirname, 'styleguide.html'),
      },
    },
  },
  server: {
    // Local dev: the sync Worker runs on :8787 via `npm run worker:dev`.
    proxy: { '/api': 'http://localhost:8787' },
  },
  preview: {
    proxy: { '/api': 'http://localhost:8787' },
  },
  test: {
    include: ['src/**/*.test.ts', 'worker/src/**/*.test.ts'],
  },
} as never);
