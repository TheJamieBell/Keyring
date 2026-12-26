import { defineConfig, type Plugin } from 'vite';

/** Dev server only: send Split's app paths to its page, as the Worker does in production. */
const splitAppPaths = (): Plugin => ({
  name: 'split-app-paths',
  configureServer(server) {
    server.middlewares.use((req, _res, next) => {
      const path = (req.url ?? '').split('?')[0]!;
      if (path === '/privacy') req.url = '/privacy/index.html';
      else if (path === '/guides') req.url = '/guides/index.html';
      else if (path === '/split' || path.startsWith('/g/')) req.url = '/split/index.html';
      next();
    });
  },
  configurePreviewServer(server) {
    server.middlewares.use((req, _res, next) => {
      const path = (req.url ?? '').split('?')[0]!;
      if (path === '/privacy') req.url = '/privacy/index.html';
      else if (path === '/guides') req.url = '/guides/index.html';
      else if (path === '/split' || path.startsWith('/g/')) req.url = '/split/index.html';
      next();
    });
  },
});
import { resolve } from 'node:path';
import { readdirSync } from 'node:fs';

// Generated guide pages and the guides hub (scripts/build-guides.mjs). Directories only: guides/index.html is the hub.
const guideInputs = Object.fromEntries(
  readdirSync(resolve(__dirname, 'guides'), { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => [`guide-${d.name}`, resolve(__dirname, 'guides', d.name, 'index.html')]),
);

/**
 * Build only: preload the two variable fonts every page uses (Latin subsets), so headings don't
 * reflow when the font arrives. Finds the hashed files Vite emitted, so the HTML sources stay
 * untouched. Not on the stats page, which is internal.
 */
const FONT_PRELOADS = ['bricolage-grotesque-latin-wght-normal', 'figtree-latin-wght-normal'];
const preloadFonts = (): Plugin => ({
  name: 'preload-fonts',
  apply: 'build',
  transformIndexHtml: {
    order: 'post',
    handler(_html, ctx) {
      if (!ctx.bundle || /(^|[\\/])stats[\\/]index\.html$/.test(ctx.filename)) return;
      const files = Object.keys(ctx.bundle);
      return FONT_PRELOADS.flatMap((prefix) => {
        const file = files.find((f) => f.startsWith(`assets/${prefix}-`) && f.endsWith('.woff2'));
        if (!file) throw new Error(`preload-fonts: no emitted font starting with ${prefix}`);
        return [{ tag: 'link', attrs: { rel: 'preload', as: 'font', type: 'font/woff2', href: `/${file}`, crossorigin: true }, injectTo: 'head' as const }];
      });
    },
  },
});

export default defineConfig({
  plugins: [splitAppPaths(), preloadFonts()],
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
        guides: resolve(__dirname, 'guides/index.html'),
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
