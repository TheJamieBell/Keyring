// Worker entry. Exports only the fetch handler and the Stats Durable Object class
// (Workers reject any other named export, such as constants).
//
// One Worker serves the whole site:
//   /api/*            → the sync handler (ciphertext only)
//   /g/*, /privacy    → the Split app's page (its router takes it from there)
//   everything else   → static files from dist/, served by Cloudflare without
//                       running this code (see run_worker_first in wrangler.toml)
import { handle, type Env } from './handler';
export { Stats } from './stats';

interface SiteEnv extends Env {
  ASSETS: Fetcher;
}

export default {
  async fetch(req: Request, env: SiteEnv, ctx: ExecutionContext) {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/')) return handle(req, env, ctx);
    if (url.pathname.startsWith('/g/') || url.pathname === '/privacy') {
      const page = await env.ASSETS.fetch(new Request(new URL('/split', url), req));
      if (!url.pathname.startsWith('/g/')) return page;
      // Group links must never show up in search results.
      const res = new Response(page.body, page);
      res.headers.set('X-Robots-Tag', 'noindex, nofollow');
      return res;
    }
    return env.ASSETS.fetch(req);
  },
} satisfies ExportedHandler<SiteEnv>;
