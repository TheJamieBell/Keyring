#!/usr/bin/env node
/**
 * Browser gate for the Split group screen: layout with big groups, focus and
 * typing surviving syncs, honest saving, concurrent edits and quick-add payers.
 *
 *   BASE=http://localhost:5302 node scripts/ux-gates/split-group.mjs
 *
 * Needs the built site served by the Worker (npm run build, then
 * `wrangler dev --config worker/wrangler.toml --local`). Set OUT=<dir> to save
 * screenshots. Exits non-zero if any check fails.
 *
 * Playwright is not a dependency of this repo: it is loaded from the local
 * install if present, otherwise from the global one.
 */
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join as pathJoin } from 'node:path';

async function loadPlaywright() {
  try {
    return await import('playwright');
  } catch {
    const root = execSync('npm root -g').toString().trim();
    return createRequire(pathJoin(root, 'noop.js'))('playwright');
  }
}

const { chromium, devices } = await loadPlaywright();
const BASE = process.env.BASE ?? 'http://localhost:5302';
const OUT = process.env.OUT;
if (OUT) mkdirSync(OUT, { recursive: true });

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------- Writes are rate limited (30 a minute): keep under it ---------- */
const writes = [];
async function budget(n = 1) {
  for (;;) {
    const now = Date.now();
    while (writes.length && now - writes[0] > 61_000) writes.shift();
    if (writes.length + n <= 26) return;
    const wait = 61_000 - (now - writes[0]) + 200;
    console.log(`  … pausing ${Math.round(wait / 1000)}s for the write limit`);
    await sleep(wait);
  }
}

const browser = await chromium.launch();

async function context(opts = {}) {
  const ctx = await browser.newContext({ ...devices['iPhone 13'], bypassCSP: true, locale: 'en-GB', timezoneId: 'Europe/London', ...opts });
  await ctx.route('**/api/e', (r) => r.fulfill({ status: 204 }));
  await ctx.route(/static\.cloudflareinsights\.com/, (r) => r.abort());
  ctx.on('request', (req) => {
    if (req.method() === 'PUT' && req.url().includes('/api/blob/')) writes.push(Date.now());
  });
  const page = await ctx.newPage();
  return { ctx, page };
}

async function shot(page, name) {
  if (OUT) await page.screenshot({ path: pathJoin(OUT, `${name}.png`) });
}

/** Start a group from /split. Returns its link. Leaves the creator on the group screen. */
async function createGroup(page, you, others, name = 'Gate trip') {
  await budget(1);
  await page.goto(`${BASE}/split`);
  await page.fill('#group-name', name);
  await page.fill('#your-name', you);
  for (const n of others) {
    await page.fill('#person-name', n);
    await page.press('#person-name', 'Enter');
  }
  await page.click('form.create button[type=submit]');
  await page.waitForURL(/\/g\//);
  await page.waitForSelector('dialog[open]');
  await page.keyboard.press('Escape');
  await page.waitForSelector('dialog[open]', { state: 'detached' });
  await page.waitForSelector('[data-k="add"]');
  return page.url();
}

async function join(page, url, name) {
  await budget(1);
  await page.goto(url);
  await page.waitForSelector('.name-grid');
  await page.locator('.name-tile', { hasText: name }).first().click();
  await page.waitForSelector('[data-k="add"]');
  await settle(page);
}

/** Wait until nothing is waiting to save. */
async function settle(page) {
  await page.waitForFunction(() => !document.querySelector('.syncpill')?.textContent?.startsWith('Saving'), null, { timeout: 10_000 });
  await sleep(400);
}

/** Ask the page to fetch the latest version now (the app polls on focus, as it does every 12s). */
async function poll(page) {
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await sleep(700);
}

async function addCost(page, line) {
  await budget(1);
  await page.click('[data-k="add"]');
  await page.waitForSelector('dialog[open] #quick');
  await page.fill('#quick', line);
  await page.click('dialog[open] button[type=submit]');
  await page.waitForSelector('dialog[open]', { state: 'detached' });
  await settle(page);
}

const toastText = (page) => page.evaluate(() => document.querySelector('#toasts .toast')?.textContent ?? '');

/* ======================================================================
   1. Nine long names at 320, 390 and 412: nothing overflows, nothing hides
   ====================================================================== */
const LONG = [
  'Alexandra Featherstone', 'Benedict Cumberbatchly', 'Charlotte Worthington', 'Dominic Fairweather-Ash',
  'Eleanor Vanderbilt-Ross', 'Frederick Montgomery', 'Georgiana Pemberton', 'Humphrey Ravenscroft',
  'Isadora Wolstenholme',
];
const A = await context();
const bigUrl = await createGroup(A.page, LONG[0], LONG.slice(1), 'Big long names');
await addCost(A.page, '180 villa');
const B = await context();
await join(B.page, bigUrl, LONG[1]);

async function layoutAt(page, who) {
  for (const w of [320, 390, 412]) {
    await page.setViewportSize({ width: w, height: 760 });
    await page.evaluate(() => document.querySelectorAll('details.fold').forEach((d) => (d.open = true)));
    await sleep(150);
    const r = await page.evaluate(() => {
      const vw = document.documentElement.clientWidth;
      const vh = window.innerHeight;
      const bar = document.querySelector('.addbar button')?.getBoundingClientRect();
      const barIn = !!bar && bar.left >= 0 && bar.right <= vw + 0.5 && bar.top >= 0 && bar.bottom <= vh + 0.5 && bar.width > 0;
      const chips = [...document.querySelectorAll('.people-strip .person')].map((el) => el.getBoundingClientRect());
      const chipsIn = chips.length > 0 && chips.every((c) => c.left >= -0.5 && c.right <= vw + 0.5 && c.width > 0);
      const waits = [...document.querySelectorAll('.person__wait')].every((el) => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= el.closest('.person').getBoundingClientRect().right + 0.5);
      const lines = [...document.querySelectorAll('.pay-line')].filter((el) => /pays you|You pay/.test(el.textContent));
      const fixedOk = lines.every((el) => {
        const f = el.querySelector('.pay-line__fixed');
        if (!f) return false;
        const fr = f.getBoundingClientRect();
        const row = el.closest('.row').getBoundingClientRect();
        return f.scrollWidth <= f.clientWidth + 1 && fr.right <= row.right + 0.5 && fr.width > 20;
      });
      const wideEls = [...document.querySelectorAll('main *')].filter((el) => {
        if (el.closest('.sr-only') || el.classList.contains('sr-only')) return false;
        const b = el.getBoundingClientRect();
        return b.width > 0 && b.right > vw + 1;
      });
      const wide = wideEls.length;
      const wideWhat = wideEls.slice(0, 3).map((el) => `${el.tagName}.${el.className}:${Math.round(el.getBoundingClientRect().right)}`).join(' ');
      return { wideWhat, sw: document.documentElement.scrollWidth, vw, barIn, chips: chips.length, chipsIn, waits, lines: lines.length, fixedOk, wide };
    });
    check(`${who} @${w}: no sideways overflow`, r.sw === r.vw && r.wide === 0, `scrollWidth ${r.sw}, clientWidth ${r.vw}, wide ${r.wide} ${r.wideWhat}`);
    check(`${who} @${w}: add bar fully in view`, r.barIn);
    check(`${who} @${w}: all ${r.chips} people chips visible, wrapped`, r.chipsIn && r.chips === 9 && r.waits);
    check(`${who} @${w}: 'pays you' / 'You pay' never clipped`, r.lines > 0 && r.fixedOk, `${r.lines} lines`);
    await shot(page, `big-${who}-${w}`);
  }
  await page.setViewportSize(devices['iPhone 13'].viewport);
}
await poll(A.page);
await layoutAt(A.page, 'payee');
await layoutAt(B.page, 'payer');

/* ======================================================================
   2. A remote change keeps focus on the same control
   ====================================================================== */
await A.page.focus('[data-k="invite"]');
await addCost(B.page, '24 taxi');
await poll(A.page);
await A.page.waitForFunction(() => document.body.textContent.includes('Taxi'));
check('focus stays on + Invite after a remote change', (await A.page.evaluate(() => document.activeElement?.dataset?.k)) === 'invite');

/* ======================================================================
   3. A typed join name survives a poll
   ====================================================================== */
const C = await context();
await C.page.goto(bigUrl);
await C.page.waitForSelector('.name-grid');
await C.page.click('[data-k="notlisted"]');
await C.page.fill('#new-member', 'Chris');
await C.page.focus('#new-member');
await addCost(B.page, '9 snacks');
await poll(C.page);
await sleep(300);
const joinState = await C.page.evaluate(() => ({ v: document.querySelector('#new-member')?.value, focused: document.activeElement?.id }));
check('typed join name survives a poll', joinState.v === 'Chris' && joinState.focused === 'new-member', JSON.stringify(joinState));
await C.ctx.close();

/* ======================================================================
   4. One local add: at most 2 full replacements of the home screen
   ====================================================================== */
await A.page.evaluate(() => {
  window.__swaps = 0;
  const root = document.getElementById('app');
  new MutationObserver((list) => {
    for (const m of list) for (const n of m.addedNodes) if (n.nodeName === 'MAIN') window.__swaps++;
  }).observe(root, { childList: true });
});
await addCost(A.page, '12 coffee');
await sleep(1500);
const swaps = await A.page.evaluate(() => window.__swaps);
check('one local add causes at most 2 home replacements', swaps <= 2, `${swaps} replacements`);
check('toast says Added once saved online', /^Added Coffee, £12(\.00)?\./.test(await toastText(A.page)), await toastText(A.page));
const just = await A.page.evaluate(() => {
  const el = document.activeElement;
  const r = el?.getBoundingClientRect();
  return { k: el?.dataset?.k ?? '', cls: el?.className ?? '', inView: !!r && r.top >= 0 && r.bottom <= innerHeight };
});
check('new row is focused, tinted and in view', just.k.startsWith('cost:') && just.cls.includes('just-added') && just.inView, JSON.stringify(just));
await shot(A.page, 'just-added');
await A.ctx.close();
await B.ctx.close();

/* ======================================================================
   5. Small group: creator card, offline honesty, concurrent edits, deletes
   ====================================================================== */
const P = await context();
const url = await createGroup(P.page, 'Ana', ['Ben', 'Cat'], 'Weekend');
check('creator with nobody joined sees "Send the link to the group"', await P.page.locator('.next__title', { hasText: 'Send the link to the group' }).count() === 1);
const sharePrimary = await P.page.evaluate(() => document.querySelector('[data-k="share"]')?.textContent ?? '');
check('share card has a Share or Copy primary button', /^(Share the link|Copy link)$/.test(sharePrimary), sharePrimary);
await shot(P.page, 'creator-share-first');
const Q = await context();
await join(Q.page, url, 'Ben');
check('join welcome toast', /^You're in, Ben\./.test(await toastText(Q.page)), await toastText(Q.page));
await poll(P.page);
await P.page.waitForFunction(() => document.querySelector('.next__title')?.textContent === 'Add your first cost');
check('creator card switches to "Add your first cost" once someone joins', true);

// Offline
const bandTop = await P.page.evaluate(() => document.querySelector('.band').getBoundingClientRect().top);
await P.ctx.setOffline(true);
await P.page.click('[data-k="add"]');
await P.page.fill('#quick', '30 groceries');
await P.page.click('dialog[open] button[type=submit]');
await P.page.waitForSelector('dialog[open]', { state: 'detached' });
await sleep(800);
const off = await P.page.evaluate(() => ({
  pill: document.querySelector('.syncpill')?.textContent,
  top: document.querySelector('.band').getBoundingClientRect().top,
  label: document.querySelector('.unsaved')?.textContent,
  toast: document.querySelector('#toasts .toast')?.textContent ?? '',
  stored: JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }),
}));
check('offline add toast says it is on this device, never Added', /is on this device\. It saves when you're back online\./.test(off.toast) && !/^Added/.test(off.toast), off.toast);
check("pill shows 'Offline · 1 change waiting'", off.pill === 'Offline · 1 change waiting', off.pill);
check('row shows Not saved yet', off.label === 'Not saved yet');
check('band does not move going offline (±1px)', Math.abs(off.top - bandTop) <= 1, `${bandTop} → ${off.top}`);
check('no pending data in browser storage', !/groceries/i.test(off.stored));
await shot(P.page, 'offline');
let warned = false;
P.page.once('dialog', async (d) => {
  warned = d.type() === 'beforeunload';
  await d.dismiss();
});
await P.page.close({ runBeforeUnload: true });
await sleep(800);
check('leaving with unsaved changes triggers the browser warning', warned);
// The page stays open after the warning is dismissed.
const pages = P.ctx.pages();
const pp = pages[0];
await budget(1);
await P.ctx.setOffline(false);
await pp.evaluate(() => window.dispatchEvent(new Event('online')));
await pp.waitForFunction(() => document.querySelector('#toasts .toast')?.textContent?.startsWith('Back online'), null, { timeout: 8000 }).catch(() => {});
check("reconnecting says 'Back online. Everything's saved.'", (await toastText(pp)) === "Back online. Everything's saved.", await toastText(pp));
await settle(pp);
P.page = pp;

// Concurrent edits: amount on one phone, title on the other, against the same version
await poll(Q.page);
const rowK = await P.page.evaluate(() => document.querySelector('[data-k^="cost:"]')?.dataset.k);
async function openEdit(page) {
  await page.click(`[data-k="${rowK}"]`);
  await page.locator('dialog[open] button', { hasText: 'Edit this cost' }).click();
  await page.waitForSelector('dialog[open] #amount');
}
await openEdit(P.page);
await openEdit(Q.page);
await budget(2);
await P.page.fill('#amount', '45');
await Q.page.fill('#title', 'Big shop');
await P.page.click('dialog[open] button[type=submit]');
await settle(P.page);
await Q.page.click('dialog[open] button[type=submit]');
await settle(Q.page);
await poll(P.page);
await poll(Q.page);
const both = await Promise.all([P, Q].map((x) => x.page.evaluate((k) => document.querySelector(`[data-k="${k}"]`)?.textContent ?? '', rowK)));
check('concurrent amount and title edits both survive', both.every((t) => t.includes('Big shop') && /£45(\.00)?\b/.test(t)), both.join(' | '));

// Delete while the other phone has the edit sheet open
await openEdit(Q.page);
await budget(2);
await P.page.click(`[data-k="${rowK}"]`);
await P.page.locator('dialog[open] button', { hasText: 'Delete this cost' }).click();
await settle(P.page);
await poll(Q.page);
await Q.page.waitForSelector('dialog[open] .cost-gone', { timeout: 5000 }).catch(() => {});
const gone = await Q.page.evaluate(() => ({ text: document.querySelector('dialog[open] .cost-gone')?.textContent ?? '', save: !!document.querySelector('dialog[open] button[type=submit]') }));
check("open edit sheet says '… deleted this cost just now.'", /^Ana deleted this cost just now\.$/.test(gone.text) && !gone.save, gone.text);
await shot(Q.page, 'deleted-under-edit');
await Q.page.locator('dialog[open] button', { hasText: 'Close' }).click();
await poll(Q.page);
await poll(P.page);
const back = await Promise.all([P, Q].map((x) => x.page.evaluate((k) => !!document.querySelector(`[data-k="${k}"]`), rowK)));
check('a cost deleted elsewhere does not come back', back.every((x) => !x));

/* ======================================================================
   6. Quick add with an unknown payer; drafts; keyboard; payments
   ====================================================================== */
await P.page.click('[data-k="add"]');
await P.page.fill('#quick', '20 taxi Bob paid');
const qa = await P.page.evaluate(() => ({
  pill: document.querySelector('dialog[open] .pill-btn')?.textContent ?? '',
  chips: document.querySelector('dialog[open] .parsed')?.textContent ?? '',
}));
check("'20 taxi Bob paid' never sets 'Paid by You'", !qa.pill.includes('You') && qa.chips.includes("Who's Bob? Not in this group"), `${qa.pill} / ${qa.chips}`);
await P.page.fill('#quick', '30 drinks paid by Bem');
const sug = await P.page.locator('dialog[open] .suggest-btn').textContent().catch(() => '');
check("near miss offers 'Did you mean Ben?'", sug === 'Did you mean Ben?', sug);
await shot(P.page, 'quick-add-unknown');
await P.page.keyboard.press('Escape');
await P.page.waitForSelector('dialog[open]', { state: 'detached' });
await P.page.waitForFunction(() => document.querySelector('#toasts .toast')?.textContent?.startsWith('Cost not saved yet.'), null, { timeout: 2000 }).catch(() => {});
check("closing a typed cost says 'Cost not saved yet.' with Reopen", (await toastText(P.page)).startsWith('Cost not saved yet.') && (await P.page.locator('#toasts .toast__action', { hasText: 'Reopen' }).count()) === 1, await toastText(P.page));
await P.page.click('[data-k="add"]');
const restored = await P.page.inputValue('#quick');
check('reopening restores the draft', restored === '30 drinks paid by Bem', restored);
await P.page.keyboard.press('Escape');
await P.page.waitForSelector('dialog[open]', { state: 'detached' });

// A remote payment appears where you're looking
await addCost(P.page, '64.20 dinner');
await poll(Q.page);
await budget(1);
await Q.page.click('[data-k^="pay:"]');
await Q.page.click('dialog[open] button[type=submit]');
await Q.page.waitForSelector('dialog[open]', { state: 'detached' });
await settle(Q.page);
await poll(P.page);
const line = await P.page.evaluate(() => document.querySelector('.changes')?.textContent ?? '');
check("a friend's payment shows one line under the hero", /^Ben paid you £21\.40\.$/.test(line), line);
await shot(P.page, 'remote-payment');
await poll(Q.page);
const paidBadge = await Q.page.evaluate(() => [...document.querySelectorAll('.row .badge')].map((b) => b.textContent));
check("covered cost rows read 'Your share is paid'", paidBadge.includes('Your share is paid'), paidBadge.join(', '));
await Q.ctx.close();

// Ending the group
await P.page.click('[data-k="menu"]');
await P.page.locator('dialog[open] button', { hasText: 'End the group for everyone' }).click();
await P.page.locator('dialog[open] button', { hasText: 'End it for everyone' }).click();
await P.page.waitForSelector('.message h1');
const ended = await P.page.evaluate(() => ({ h: document.querySelector('.message h1')?.textContent, title: document.title, sealed: !!document.querySelector('.message .mascot') }));
check("the creator who ended it sees 'Done. The group is deleted.'", ended.h === 'Done. The group is deleted.' && !ended.title.includes('Weekend'), JSON.stringify(ended));
await shot(P.page, 'ended');
await P.ctx.close();

/* ---------- Two people, one cost, settled ---------- */
const S = await context();
const url2 = await createGroup(S.page, 'Dee', ['Eli'], 'Pair');
await addCost(S.page, '10 lunch');
const T = await context();
await join(T.page, url2, 'Eli');
await budget(1);
await T.page.click('[data-k^="pay:"]');
await T.page.click('dialog[open] button[type=submit]');
await T.page.waitForSelector('dialog[open]', { state: 'detached' });
await settle(T.page);
const settledUi = await T.page.evaluate(() => ({ text: document.body.textContent, btn: document.querySelector('[data-k="allcosts"]')?.textContent }));
check("one settled cost reads 'That cost is settled.' and 'See the settled cost'", settledUi.text.includes('That cost is settled.') && settledUi.btn === 'See the settled cost', settledUi.btn);
await shot(T.page, 'settled');
await T.ctx.close();

// The Add it button stays above a phone keyboard (Pixel 7, 461px tall)
await S.ctx.close();
const K = await context({ ...devices['Pixel 7'], viewport: { width: 412, height: 461 } });
await createGroup(K.page, 'Fay', ['Gus', 'Hal', 'Ivy', 'Jon'], 'Keyboard');
await K.page.click('[data-k="add"]');
await K.page.waitForSelector('dialog[open] #quick');
await K.page.focus('#quick');
await sleep(400);
const addIt = await K.page.evaluate(() => {
  const b = [...document.querySelectorAll('dialog[open] button[type=submit]')][0]?.getBoundingClientRect();
  return !!b && b.top >= 0 && b.bottom <= innerHeight + 0.5;
});
check("'Add it' stays visible above the keyboard", addIt);
await shot(K.page, 'keyboard');
await K.ctx.close();

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
