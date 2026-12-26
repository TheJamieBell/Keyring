// Browser gate for the site shell: header, nav, footer geometry, scrolling and the QR page's
// navigation and feedback. Runs against a local build served by the Worker:
//
//   npm run build
//   CI=1 WRANGLER_SEND_METRICS=false npx wrangler dev --config worker/wrangler.toml --port 5304 --local
//   node scripts/ux-gates/site.mjs            (BASE=http://localhost:5304 by default)
//
// Playwright is not a dependency of this repo; it's loaded from PLAYWRIGHT (a path to the package)
// or the machine-wide install, like the other gates. Exits non-zero if any check fails.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const PLAYWRIGHT = process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright';
const { chromium, devices } = require(PLAYWRIGHT);
const BASE = (process.env.BASE || 'http://localhost:5304').replace(/\/$/, '');

const PAGES = ['/', '/qr', '/qr/wifi', '/guides', '/guides/split-holiday-costs', '/this-page-does-not-exist'];

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
};

async function context(browser, opts = {}) {
  const ctx = await browser.newContext({ bypassCSP: true, acceptDownloads: true, ...opts });
  await ctx.route('**/api/e', (r) => r.fulfill({ status: 204 }));
  await ctx.route('**/static.cloudflareinsights.com/**', (r) => r.abort());
  return ctx;
}

/** Elements that stick out past the right edge of the viewport (ignoring ones clipped by a scroller). */
const OVERFLOW = () => {
  const vw = document.documentElement.clientWidth;
  const out = [];
  for (const el of document.body.querySelectorAll('*')) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height || r.right <= vw + 1) continue;
    if (el.closest('.sr-only, .skip, [hidden]')) continue;
    let clipped = false;
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const ox = getComputedStyle(p).overflowX;
      if (ox !== 'visible') { clipped = true; break; }
    }
    if (clipped) continue;
    out.push(`${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? `.${el.className.split(' ')[0]}` : ''} right=${Math.round(r.right)}`);
  }
  return out.slice(0, 5);
};

async function main() {
  const browser = await chromium.launch();
  try {
    /* 1. No sideways scrolling at 320px, or at 200% text */
    for (const big of [false, true]) {
      const ctx = await context(browser, { viewport: { width: big ? 375 : 320, height: 700 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
      const page = await ctx.newPage();
      for (const path of PAGES) {
        await page.goto(BASE + path, { waitUntil: 'load' });
        if (big) await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
        await page.waitForTimeout(100);
        const bad = await page.evaluate(OVERFLOW);
        check(`no horizontal overflow on ${path} at ${big ? '200% text' : '320px'}`, bad.length === 0, bad.join(', '));
        // The skip link stays out of sight until it's focused, at any text size.
        const skip = await page.evaluate(() => {
          const s = document.querySelector('.skip');
          return s ? s.getBoundingClientRect().bottom : -1;
        });
        check(`skip link hidden on ${path} at ${big ? '200% text' : '320px'}`, skip <= 0, `bottom=${Math.round(skip)}`);
      }
      await ctx.close();
    }

    /* 2. The wordmark sits in the same place on every page */
    for (const width of [375, 768, 1280]) {
      const ctx = await context(browser, { viewport: { width, height: 800 } });
      const page = await ctx.newPage();
      const boxes = [];
      for (const path of PAGES) {
        await page.goto(BASE + path, { waitUntil: 'load' });
        await page.evaluate(() => document.fonts.ready);
        boxes.push(await page.evaluate(() => {
          const r = document.querySelector('.site-header .logo').getBoundingClientRect();
          return { x: Math.round(r.x * 10) / 10, y: Math.round(r.y * 10) / 10, h: Math.round(r.height * 10) / 10 };
        }));
      }
      const same = boxes.every((b) => b.x === boxes[0].x && b.h === boxes[0].h && b.y === boxes[0].y);
      check(`wordmark x, y and height equal across pages at ${width}px`, same, JSON.stringify(boxes[0]) + (same ? '' : ` vs ${JSON.stringify(boxes)}`));
      await ctx.close();
    }

    /* 3. /#faq lands on its target straight away (no smooth scroll on load) */
    {
      const ctx = await context(browser, { ...devices['iPhone 13'] });
      const page = await ctx.newPage();
      // Record where the target is on every frame for a moment after load. The first frame where the
      // page has moved at all must already be (nearly) on target: an instant jump, not a glide.
      await page.addInitScript(() => {
        const frames = [];
        window.__frames = frames;
        window.addEventListener('load', () => {
          const t0 = performance.now();
          const tick = () => {
            const t = document.getElementById('faq');
            frames.push({ y: scrollY, top: t ? t.getBoundingClientRect().top : null });
            if (performance.now() - t0 < 800) requestAnimationFrame(tick);
            else window.__framesDone = true;
          };
          requestAnimationFrame(tick);
        });
      });
      await page.goto(`${BASE}/#faq`, { waitUntil: 'load' });
      await page.waitForFunction(() => window.__framesDone === true);
      const frames = await page.evaluate(() => window.__frames);
      const pad = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0);
      const first = frames.find((f) => f.y > 0) ?? frames[0];
      const last = frames.at(-1);
      check('/#faq lands within 20px of its target in the first frame after load', Math.abs(first.top - pad) <= 20 && Math.abs(last.top - pad) <= 20, `first moved frame top=${Math.round(first.top)}, settled top=${Math.round(last.top)}, padding=${pad}`);
      await page.locator('#faq-title').click();
      const smoothAfter = await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior);
      check('in-page links scroll smoothly once the page has loaded', smoothAfter === 'smooth', smoothAfter);
      await ctx.close();
    }

    /* 4–7. The QR page */
    {
      const ctx = await context(browser, { ...devices['iPhone 13'] });
      const page = await ctx.newPage();
      await page.goto(`${BASE}/qr`, { waitUntil: 'load' });

      // 6. Tap targets
      const small = await page.evaluate(() => {
        const out = [];
        const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
        for (const el of document.querySelectorAll('a, button, input, select, textarea, summary')) {
          if (!visible(el) || el.closest('.sr-only, .skip')) continue;
          // Links inside running text are excepted, except the "More guides" list.
          if (el.tagName === 'A' && el.closest('p') && !el.closest('.qr__more')) continue;
          const target = el.type === 'checkbox' || el.type === 'color' ? el.closest('label') ?? el : el;
          const h = target.getBoundingClientRect().height;
          if (h < 44 - 0.5) out.push(`${el.tagName.toLowerCase()}#${el.id || el.textContent.trim().slice(0, 20)} ${Math.round(h)}px`);
        }
        return out;
      });
      check('every interactive element on /qr is at least 44px tall', small.length === 0, small.join(', '));

      // 4. Wi-Fi tab updates the address and the heading
      await page.click('[data-kind="wifi"]');
      const after = await page.evaluate(() => ({ path: location.pathname + location.search, h1: document.querySelector('.qr__intro h1').textContent, title: document.title, len: history.length }));
      check('switching to Wi-Fi updates the path to /qr/wifi', after.path === '/qr/wifi', after.path);
      check('switching to Wi-Fi updates the heading and title', after.h1 === 'Make a Wi-Fi QR code' && after.title.startsWith('Free Wi-Fi QR Code Generator'), `${after.h1} | ${after.title}`);
      await page.click('[data-kind="text"]');
      const text = await page.evaluate(() => ({ path: location.pathname + location.search, h1: document.querySelector('.qr__intro h1').textContent, len: history.length }));
      check('switching to Text uses /qr?type=text without adding history', text.path === '/qr?type=text' && text.h1 === 'Make a text QR code' && text.len === after.len, JSON.stringify(text));
      await page.click('[data-kind="wifi"]');

      // 5. Enter in Network name moves to Password; the missing-password hint appears only then
      await page.fill('#wifi-ssid', 'Gate test');
      await page.focus('#wifi-ssid');
      await page.keyboard.press('Enter');
      const focused = await page.evaluate(() => document.activeElement?.id);
      check('Enter in Network name focuses Password', focused === 'wifi-pass', focused);
      const hint = await page.textContent('#wifi-need-pass');
      check('the missing-password hint shows while the password is empty', hint === 'Add the password to make your code, or choose None if the network is open.', hint);
      await page.fill('#wifi-pass', 'secret-pass');
      const hint2 = await page.textContent('#wifi-need-pass');
      check('the hint goes once the password is in', hint2 === '', hint2);
      const urlHasTyped = await page.evaluate(() => /Gate|secret/.test(location.href + document.title));
      check('nothing typed reaches the address or title', !urlHasTyped);

      // 7. Download feedback
      await page.locator('#dl-png').scrollIntoViewIfNeeded();
      const [download] = await Promise.all([page.waitForEvent('download'), page.click('#dl-png')]);
      const label = (await page.textContent('#dl-png')).trim();
      const status = await page.waitForFunction(() => document.getElementById('dl-status').textContent, null, { timeout: 2000 }).then((h) => h.jsonValue());
      const next = await page.textContent('#next-step');
      check('a download shows "Downloaded" on the button', label === 'Downloaded', label);
      check('a download is announced with the file name', status === 'Downloaded qr-wifi.png. Look in your Downloads or Files.' && download.suggestedFilename() === 'qr-wifi.png', status);
      check('a download shows the next step for Wi-Fi', next === 'Print it where guests can see it. Test it with your phone camera first.', next);
      await page.waitForTimeout(2200);
      check('the button goes back to its label after two seconds', (await page.textContent('#dl-png')).trim() === 'Download PNG');
      await ctx.close();
    }
  } finally {
    await browser.close();
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
