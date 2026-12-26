#!/usr/bin/env node
/**
 * Browser gate for the Split shell: header geometry, overflow, the create form's Enter flow,
 * the skip control and reduced-motion press feedback.
 *
 * Needs a built site served by the Worker, e.g.
 *   npm run build
 *   CI=1 WRANGLER_SEND_METRICS=false npx wrangler dev --config worker/wrangler.toml --port 5303 --local
 *   node scripts/ux-gates/split-shell.mjs            (BASE=http://localhost:5303 by default)
 *
 * Playwright is not a project dependency: set PLAYWRIGHT to its path if it isn't globally installed.
 * Nothing here sends anything anywhere but the local server: analytics are answered locally.
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const PW = process.env.PLAYWRIGHT || '/opt/node-tools/node_modules/playwright';
let playwright;
try {
  playwright = require(PW);
} catch {
  playwright = require('playwright');
}
const { chromium, devices } = playwright;
const BASE = process.env.BASE || 'http://localhost:5303';

const failures = [];
const check = (ok, label, detail = '') => {
  console.log(`${ok ? 'pass' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
  if (!ok) failures.push(label);
};

async function context(browser, opts = {}) {
  const ctx = await browser.newContext({ bypassCSP: true, ...opts });
  await ctx.route('**/api/e', (r) => r.fulfill({ status: 204 }));
  await ctx.route('**/static.cloudflareinsights.com/**', (r) => r.abort());
  return ctx;
}

/** Left x of the wordmark and the header's height, on Split pages or the Vite pages. */
async function geometry(page) {
  return page.evaluate(() => {
    const header = document.querySelector('.topbar, .site-header');
    const mark = document.querySelector('.topbar .wordmark, .site-header .logo');
    if (!header || !mark) return null;
    return { x: mark.getBoundingClientRect().left, h: header.getBoundingClientRect().height };
  });
}

async function makeGroup(browser) {
  const ctx = await context(browser, { viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/split`);
  await page.fill('#group-name', 'Gate test');
  await page.fill('#your-name', 'Ana');
  await page.fill('#person-name', 'Ben');
  await page.keyboard.press('Enter');
  await page.click('button[type=submit]');
  await page.waitForURL(/\/g\//, { timeout: 15000 });
  const url = page.url();
  await ctx.close();
  return url;
}

const browser = await chromium.launch();
try {
  const groupUrl = await makeGroup(browser);
  const groupPath = groupUrl.slice(BASE.length);

  // 1. Header geometry matches / and /qr within 2px.
  for (const width of [375, 768, 1280]) {
    const ctx = await context(browser, { viewport: { width, height: 900 } });
    const page = await ctx.newPage();
    const at = {};
    for (const path of ['/', '/qr', '/split', '/privacy', groupPath]) {
      await page.goto(BASE + path);
      await page.waitForSelector('.topbar .wordmark, .site-header .logo');
      await page.evaluate(() => document.fonts.ready);
      at[path.startsWith('/g/') ? '/g/…' : path] = await geometry(page);
    }
    const ref = at['/'];
    for (const [path, g] of Object.entries(at)) {
      const ok = !!g && !!ref && Math.abs(g.x - ref.x) <= 2 && Math.abs(g.h - ref.h) <= 2;
      check(ok, `header geometry ${path} @${width}`, g ? `x ${g.x.toFixed(1)} vs ${ref.x.toFixed(1)}, h ${g.h.toFixed(1)} vs ${ref.h.toFixed(1)}` : 'missing');
    }
    await ctx.close();
  }

  // 2. No horizontal overflow on /split at 320 wide, and with 200% text.
  {
    const ctx = await context(browser, { ...devices['iPhone SE'], viewport: { width: 320, height: 568 } });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/split`);
    const over = () => page.evaluate(() => {
      const w = document.documentElement.clientWidth;
      let worst = 0;
      for (const el of document.querySelectorAll('body *')) {
        const r = el.getBoundingClientRect();
        if (r.width && r.right > w + 1) worst = Math.max(worst, r.right - w);
      }
      return worst;
    });
    check((await over()) === 0, 'no horizontal overflow on /split at 320px', `${await over()}px`);
    await page.addStyleTag({ content: 'html{font-size:200%}' });
    check((await over()) === 0, 'no horizontal overflow on /split at 200% text', `${await over()}px`);
    await ctx.close();
  }

  // 3–5. Create form on a phone.
  {
    const ctx = await context(browser, { ...devices['iPhone 13'] });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/split`);
    await page.focus('#group-name');
    await page.keyboard.type('Lisbon');
    await page.keyboard.press('Enter');
    const focused = await page.evaluate(() => document.activeElement?.id);
    const errs = await page.evaluate(() => [...document.querySelectorAll('.field-error')].filter((e) => e.textContent && e.getBoundingClientRect().height > 0).length);
    check(focused === 'your-name' && errs === 0, 'Enter in group name moves to "Your name" without an error', `focus ${focused}, errors ${errs}`);

    await page.reload();
    await page.click('button[type=submit]');
    await page.waitForTimeout(700);
    const box = await page.evaluate(() => {
      const e = document.getElementById('err-group-name');
      const r = e?.getBoundingClientRect();
      return r && e?.textContent ? { top: r.top, bottom: r.bottom, vh: innerHeight, inv: document.getElementById('group-name')?.getAttribute('aria-invalid') } : null;
    });
    check(!!box && box.top >= 0 && box.bottom <= box.vh && box.inv === 'true', 'empty Seal shows the group-name error in view', JSON.stringify(box));
    await ctx.close();
  }

  // 6. Skip control: first Tab, a button, leaves the address alone.
  // /split is checked on a phone: on desktop the group name takes focus on load, by design.
  for (const path of ['/split', groupPath]) {
    const ctx = await context(browser, path === '/split' ? { ...devices['iPhone 13'] } : { viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    await page.goto(BASE + path);
    await page.waitForSelector('.topbar .skip');
    await page.waitForTimeout(300);
    await page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.blur() : null));
    const before = await page.evaluate(() => location.href);
    await page.keyboard.press('Tab');
    const tag = await page.evaluate(() => `${document.activeElement?.tagName}.${document.activeElement?.className}`);
    await page.keyboard.press('Enter');
    const after = await page.evaluate(() => ({ href: location.href, active: document.activeElement?.tagName }));
    const label = path.startsWith('/g/') ? '/g/…' : path;
    check(tag === 'BUTTON.skip', `first Tab on ${label} focuses the skip button`, tag);
    check(after.href === before && after.active === 'H1', `skip on ${label} keeps the address and focuses the h1`, `${after.active}`);
    await ctx.close();
  }

  // 7. Reduced motion: a pressed .btn still moves.
  {
    const ctx = await context(browser, { viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/split`);
    const btn = page.locator('.add-person .btn');
    const rest = await btn.evaluate((el) => getComputedStyle(el).transform);
    const b = await btn.boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(200);
    const pressed = await btn.evaluate((el) => getComputedStyle(el).transform);
    await page.mouse.up();
    check(pressed !== rest && pressed !== 'none', 'under reduced motion a pressed .btn still sinks', `${rest} -> ${pressed}`);
    await ctx.close();
  }
} finally {
  await browser.close();
}

if (failures.length) {
  console.log(`\n${failures.length} check(s) failed.`);
  process.exit(1);
}
console.log('\nAll split-shell checks passed.');
