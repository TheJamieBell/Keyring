/**
 * Browser gate for Split's sheets, history and toasts. Not part of `npm test`.
 *
 * Run it against a production build served by the Worker:
 *
 *   npm run build
 *   npx wrangler dev --config worker/wrangler.toml --port 5150 --local --persist-to "$(mktemp -d)"
 *   node scripts/ux-gates/split-sheets.mjs            # BASE=http://localhost:5150 by default
 *
 * Playwright is not a project dependency: install it anywhere and point PLAYWRIGHT_PATH at it
 * (e.g. PLAYWRIGHT_PATH=/usr/local/lib/node_modules/playwright). Exits non-zero on any failure.
 *
 * It checks, on Pixel 7 emulation:
 * - the URL (path and #key) is byte-identical before, during and after every sheet;
 * - Back with a sheet open closes the sheet and stays on /g/;
 * - menu > Invite > X hands focus back to the ⋯ button;
 * - a toast shown while a sheet is open sits inside the dialog, fully opaque;
 * - Esc closes with the exit animation, and at once under reduced motion;
 * - under reduced motion, every animation running when a sheet opens (::backdrop included) is 150ms or less.
 */
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium, devices } = require(process.env.PLAYWRIGHT_PATH || 'playwright');

const BASE = process.env.BASE || 'http://localhost:5150';
let failures = 0;
const check = (ok, label, detail = '') => {
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  (${detail})` : ''}`);
};

async function newPage(browser, reducedMotion = 'no-preference') {
  const context = await browser.newContext({ ...devices['Pixel 7'], bypassCSP: true, reducedMotion });
  await context.route('**/api/e', (r) => r.fulfill({ status: 204 }));
  await context.route('https://static.cloudflareinsights.com/**', (r) => r.abort());
  const page = await context.newPage();
  return { context, page };
}

const openDialogs = (page) => page.locator('dialog[open]').count();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitNoDialog(page, timeout = 1500) {
  await page.waitForFunction(() => !document.querySelector('dialog'), null, { timeout });
}

/** Create a group with two people; resolves on /g/<id>#<key> with the sealed moment open. */
async function createGroup(page) {
  await page.goto(`${BASE}/split`);
  await page.fill('#group-name', 'Gate trip');
  await page.fill('#your-name', 'Ann');
  await page.fill('#person-name', 'Ben');
  await page.locator('.add-person button', { hasText: 'Add' }).first().click();
  await page.locator('form button[type=submit]').last().click();
  await page.waitForURL(/\/g\/[^#]+#.+/);
  await page.waitForSelector('dialog[open]');
}

/** Opens a sheet with `open`, checks Back closes it on the same href and history is consumed. */
async function backCloses(page, name, open) {
  const before = page.url();
  const len = await page.evaluate(() => history.length);
  await open();
  await page.waitForSelector('dialog[open]');
  const during = page.url();
  const lenOpen = await page.evaluate(() => history.length);
  await page.goBack();
  await waitNoDialog(page);
  await sleep(100);
  const after = page.url();
  check(before === during && during === after, `${name}: href byte-identical before, during and after`, before === during && during === after ? '' : `${before} / ${during} / ${after}`);
  check(lenOpen - len <= 1, `${name}: history grows by at most one entry`, `${len} -> ${lenOpen}`);
  check(new URL(after).pathname.startsWith('/g/') && (await openDialogs(page)) === 0, `${name}: Back closes the sheet and stays in the group`);
}

const browser = await chromium.launch();
try {
  const { context, page } = await newPage(browser);

  // Sealed moment
  await createGroup(page);
  const sealHref = page.url();
  await page.goBack();
  await waitNoDialog(page);
  check(page.url() === sealHref, 'seal: Back keeps the exact group href', page.url());
  check((await openDialogs(page)) === 0, 'seal: Back closes the sheet');
  // Re-open via a fresh visit isn't needed: X on the seal sheet is covered by the others.

  // Add a cost Ben paid, so there is something to settle.
  await backCloses(page, 'add a cost', () => page.locator('.addbar button').click());
  await page.locator('.addbar button').click();
  await page.waitForSelector('dialog[open] #quick');
  await page.fill('#amount', '40');
  await page.fill('#title', 'Dinner');
  await page.locator('dialog[open] .pill-btn[aria-controls=payer-panel]').click();
  await page.locator('#payer-panel button', { hasText: 'Ben' }).click();
  await page.locator('dialog[open] button[type=submit]').click();
  await waitNoDialog(page);
  await sleep(200);

  // Menu
  const menuBtn = page.locator('button[aria-label="Group menu"]');
  await backCloses(page, 'menu', () => menuBtn.click());

  // Settle
  await backCloses(page, 'settle', () => page.locator('button', { hasText: /^Settle up/ }).first().click());

  // Chained: menu > Invite > X returns focus to the ⋯ button, history does not grow.
  const len0 = await page.evaluate(() => history.length);
  await menuBtn.click();
  await page.waitForSelector('dialog[open]');
  await page.locator('dialog[open] button', { hasText: 'Invite people' }).click();
  await page.waitForFunction(() => document.querySelector('dialog[open]:not(.is-closing) h2')?.textContent === 'Invite people');
  await page.locator('dialog[open]:not(.is-closing) .sheet__close').click();
  await waitNoDialog(page);
  await sleep(150);
  const focused = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'));
  check(focused === 'Group menu', 'menu > Invite > X: focus returns to the ⋯ button', String(focused));
  const len1 = await page.evaluate(() => history.length);
  check(len1 - len0 <= 1, 'menu > Invite: history does not grow from the chain', `${len0} -> ${len1}`);
  check(new URL(page.url()).pathname.startsWith('/g/'), 'menu > Invite: still in the group');

  // A toast while a sheet is open lands inside the dialog, never dimmed.
  await menuBtn.click();
  await page.waitForSelector('dialog[open] #add-member');
  await page.fill('#add-member', 'Cat');
  await page.locator('dialog[open] .add-person button[type=submit]').click();
  await sleep(350);
  const t = await page.evaluate(() => {
    const d = document.querySelector('dialog[open]');
    const el = document.querySelector('.toast');
    if (!d || !el) return null;
    const a = el.getBoundingClientRect();
    const b = d.getBoundingClientRect();
    return { inside: d.contains(el) && a.top >= b.top && a.bottom <= b.bottom && a.left >= b.left && a.right <= b.right, opacity: getComputedStyle(el).opacity };
  });
  check(!!t?.inside, 'toast while a sheet is open sits inside the dialog');
  check(t?.opacity === '1', 'that toast is fully opaque', String(t?.opacity));

  // Esc closes with the exit animation.
  await page.keyboard.press('Escape');
  await sleep(60);
  const stillThere = (await page.locator('dialog').count()) > 0;
  await sleep(240);
  const goneBy300 = (await page.locator('dialog').count()) === 0;
  check(stillThere && goneBy300, 'Esc animates the close (present at 60ms, gone by 300ms)', `${stillThere} / ${goneBy300}`);
  await sleep(100);
  check(new URL(page.url()).pathname.startsWith('/g/') && page.url() === sealHref, 'Esc: href unchanged');

  // Reduced motion: Esc closes at once.
  const groupHref = page.url();
  const rm = await newPage(browser, 'reduce');
  await rm.page.goto(`${BASE}/split`); // same origin, so the saved group is not shared across contexts: open by link
  await rm.page.goto(groupHref);
  await rm.page.waitForSelector('.band, .page');
  // A fresh device has to pick a name first.
  const ann = rm.page.locator('button', { hasText: /^Ann/ }).first();
  if (await ann.count()) {
    await ann.click();
    const yes = rm.page.locator('dialog[open] .btn--primary');
    if (await yes.count()) await yes.click();
  }
  await rm.page.waitForSelector('button[aria-label="Group menu"]');
  await rm.page.waitForTimeout(300);
  await rm.page.locator('button[aria-label="Group menu"]').click();
  await rm.page.waitForSelector('dialog[open]');
  // Every animation running as the sheet opens (the dialog, its ::backdrop, children) is 150ms or less.
  const anims = await rm.page.evaluate(() => document.getAnimations().map((a) => ({
    name: a.animationName || a.constructor.name,
    target: a.effect?.pseudoElement || a.effect?.target?.className || '',
    ms: Number(a.effect?.getComputedTiming().duration) || 0,
  })));
  const slow = anims.filter((a) => a.ms > 150);
  check(slow.length === 0, 'reduced motion: every animation when a sheet opens is 150ms or less',
    slow.length ? slow.map((a) => `${a.name} ${a.target} ${a.ms}ms`).join(', ') : `${anims.length} checked`);
  check(anims.some((a) => a.target === '::backdrop'), 'reduced motion: the ::backdrop animation was measured');
  await rm.page.keyboard.press('Escape');
  await sleep(50);
  check((await rm.page.locator('dialog').count()) === 0, 'reduced motion: Esc closes within 50ms');
  await rm.context.close();
  await context.close();
} catch (e) {
  failures++;
  console.log('FAIL  gate crashed:', e?.message || e);
} finally {
  await browser.close();
}
console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);
