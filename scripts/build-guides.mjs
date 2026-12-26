// Builds the static guide pages, the guides hub, the sitemap, llms.txt, the guide slug list,
// the Split page's FAQ markup and static content, the homepage guide links, the QR page's FAQ
// and the whole Wi-Fi QR page, from scripts/guides.json, src/content/split-*.json and
// src/qr/faq*.json. Runs before every build (npm run guides).
//
// Every edit to a hand-written page (qr/index.html, index.html, split/index.html) goes through
// must(), which throws if its target is missing, so a markup change can't silently break a page.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const SITE = 'https://keyring.site';
const guides = JSON.parse(readFileSync('scripts/guides.json', 'utf8'));
const faq = JSON.parse(readFileSync('src/content/split-faq.json', 'utf8'));

/* ---------- Helpers ---------- */

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const json = (o) => JSON.stringify(o).replace(/</g, '\\u003c');
const toolOf = (g) => g.tool ?? 'split';

/** Replace `find` (string or regex) in `src`, or throw naming what was missing. */
function must(src, find, replacement, what) {
  const found = typeof find === 'string' ? src.includes(find) : find.test(src);
  if (!found) throw new Error(`build-guides: couldn't find ${what}. Update scripts/build-guides.mjs to match the page.`);
  return src.replace(find, typeof replacement === 'string' ? () => replacement : replacement);
}

const faqLd = (items) => ({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: items.map(({ q, a }) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) });
const crumbsLd = (items) => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: items.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: `${SITE}${path}` })),
});

/* ---------- Shared bits ---------- */

const BEACON = `<script type="module" src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token": "20ac585052d948ce8203fe3556c2a8f5"}'></script>`;

/** Per-tool settings. Guides can override the call-to-action fields in guides.json. */
const TOOL = {
  split: {
    name: 'Split', section: 'Splitting costs', colour: 'brass', image: `${SITE}/og.png`,
    ctaHref: '/split', ctaLabel: 'Start a free group', ctaNote: 'No app, no sign-up, about a minute.',
    ctaTitle: 'Try it on your next trip', ctaText: 'Share one link and everyone taps their name. Encrypted on your phone, so not even we can read it. Free, no ads.',
  },
  qr: {
    name: 'QR codes', section: 'QR codes', colour: 'pink', image: `${SITE}/og-home.png`,
    ctaHref: '/qr', ctaLabel: 'Make a QR code', ctaNote: 'Free, no account, made on your device.',
    ctaTitle: 'Make a code that keeps working', ctaText: 'Your link goes straight into the code. No account, and scans never touch Keyring.',
  },
};
const TOOL_ORDER = ['split', 'qr'];

/**
 * The name on the Split tag's example sticker. The homepage uses Priya; if a guide already has a
 * Priya in its worked example, the guide tags use a name no guide uses, so the sticker never looks
 * like it belongs to that example.
 */
const guidesText = JSON.stringify(guides);
const usesName = (n) => new RegExp(`\\b${n}\\b`).test(guidesText);
const DEMO_NAME = !usesName('Priya') ? 'Priya' : (['Alex', 'Dee', 'Cal', 'Max'].find((n) => !usesName(n)) ?? 'Priya');

/** The pictures on the tool tags: the same examples as the homepage tags (index.html). */
const DEMO = {
  split: `<div class="demo-balance">
            <span class="demo-balance__group">Example</span>
            <span class="demo-balance__label">${DEMO_NAME} pays you</span>
            <span class="demo-balance__sum">£45.00</span>
          </div>`,
  // A real QR code: it scans to keyring.site/qr. Copied from index.html; hidden from screen
  // readers here because the whole tag is one link with its own words.
  qr: `<svg class="demo-qr" viewBox="0 0 33 33" aria-hidden="true" focusable="false" shape-rendering="crispEdges"><rect width="33" height="33" fill="#fff"/><path d="M4 4h1v1h-1zM5 4h1v1h-1zM6 4h1v1h-1zM7 4h1v1h-1zM8 4h1v1h-1zM9 4h1v1h-1zM10 4h1v1h-1zM12 4h1v1h-1zM14 4h1v1h-1zM16 4h1v1h-1zM18 4h1v1h-1zM22 4h1v1h-1zM23 4h1v1h-1zM24 4h1v1h-1zM25 4h1v1h-1zM26 4h1v1h-1zM27 4h1v1h-1zM28 4h1v1h-1zM4 5h1v1h-1zM10 5h1v1h-1zM13 5h1v1h-1zM14 5h1v1h-1zM20 5h1v1h-1zM22 5h1v1h-1zM28 5h1v1h-1zM4 6h1v1h-1zM6 6h1v1h-1zM7 6h1v1h-1zM8 6h1v1h-1zM10 6h1v1h-1zM12 6h1v1h-1zM16 6h1v1h-1zM17 6h1v1h-1zM20 6h1v1h-1zM22 6h1v1h-1zM24 6h1v1h-1zM25 6h1v1h-1zM26 6h1v1h-1zM28 6h1v1h-1zM4 7h1v1h-1zM6 7h1v1h-1zM7 7h1v1h-1zM8 7h1v1h-1zM10 7h1v1h-1zM13 7h1v1h-1zM15 7h1v1h-1zM17 7h1v1h-1zM18 7h1v1h-1zM20 7h1v1h-1zM22 7h1v1h-1zM24 7h1v1h-1zM25 7h1v1h-1zM26 7h1v1h-1zM28 7h1v1h-1zM4 8h1v1h-1zM6 8h1v1h-1zM7 8h1v1h-1zM8 8h1v1h-1zM10 8h1v1h-1zM14 8h1v1h-1zM15 8h1v1h-1zM16 8h1v1h-1zM17 8h1v1h-1zM22 8h1v1h-1zM24 8h1v1h-1zM25 8h1v1h-1zM26 8h1v1h-1zM28 8h1v1h-1zM4 9h1v1h-1zM10 9h1v1h-1zM12 9h1v1h-1zM13 9h1v1h-1zM14 9h1v1h-1zM18 9h1v1h-1zM22 9h1v1h-1zM28 9h1v1h-1zM4 10h1v1h-1zM5 10h1v1h-1zM6 10h1v1h-1zM7 10h1v1h-1zM8 10h1v1h-1zM9 10h1v1h-1zM10 10h1v1h-1zM12 10h1v1h-1zM14 10h1v1h-1zM16 10h1v1h-1zM18 10h1v1h-1zM20 10h1v1h-1zM22 10h1v1h-1zM23 10h1v1h-1zM24 10h1v1h-1zM25 10h1v1h-1zM26 10h1v1h-1zM27 10h1v1h-1zM28 10h1v1h-1zM15 11h1v1h-1zM16 11h1v1h-1zM19 11h1v1h-1zM20 11h1v1h-1zM4 12h1v1h-1zM6 12h1v1h-1zM10 12h1v1h-1zM11 12h1v1h-1zM13 12h1v1h-1zM15 12h1v1h-1zM16 12h1v1h-1zM20 12h1v1h-1zM23 12h1v1h-1zM26 12h1v1h-1zM28 12h1v1h-1zM5 13h1v1h-1zM7 13h1v1h-1zM8 13h1v1h-1zM9 13h1v1h-1zM11 13h1v1h-1zM13 13h1v1h-1zM14 13h1v1h-1zM16 13h1v1h-1zM19 13h1v1h-1zM22 13h1v1h-1zM23 13h1v1h-1zM25 13h1v1h-1zM27 13h1v1h-1zM28 13h1v1h-1zM4 14h1v1h-1zM5 14h1v1h-1zM6 14h1v1h-1zM8 14h1v1h-1zM10 14h1v1h-1zM11 14h1v1h-1zM12 14h1v1h-1zM13 14h1v1h-1zM14 14h1v1h-1zM15 14h1v1h-1zM17 14h1v1h-1zM19 14h1v1h-1zM22 14h1v1h-1zM25 14h1v1h-1zM26 14h1v1h-1zM28 14h1v1h-1zM4 15h1v1h-1zM5 15h1v1h-1zM6 15h1v1h-1zM7 15h1v1h-1zM8 15h1v1h-1zM11 15h1v1h-1zM12 15h1v1h-1zM13 15h1v1h-1zM14 15h1v1h-1zM16 15h1v1h-1zM18 15h1v1h-1zM19 15h1v1h-1zM20 15h1v1h-1zM21 15h1v1h-1zM24 15h1v1h-1zM25 15h1v1h-1zM4 16h1v1h-1zM5 16h1v1h-1zM6 16h1v1h-1zM9 16h1v1h-1zM10 16h1v1h-1zM11 16h1v1h-1zM12 16h1v1h-1zM16 16h1v1h-1zM18 16h1v1h-1zM19 16h1v1h-1zM20 16h1v1h-1zM22 16h1v1h-1zM23 16h1v1h-1zM28 16h1v1h-1zM5 17h1v1h-1zM6 17h1v1h-1zM7 17h1v1h-1zM11 17h1v1h-1zM12 17h1v1h-1zM16 17h1v1h-1zM17 17h1v1h-1zM19 17h1v1h-1zM20 17h1v1h-1zM21 17h1v1h-1zM22 17h1v1h-1zM23 17h1v1h-1zM27 17h1v1h-1zM28 17h1v1h-1zM4 18h1v1h-1zM5 18h1v1h-1zM6 18h1v1h-1zM10 18h1v1h-1zM12 18h1v1h-1zM13 18h1v1h-1zM16 18h1v1h-1zM19 18h1v1h-1zM20 18h1v1h-1zM21 18h1v1h-1zM25 18h1v1h-1zM26 18h1v1h-1zM28 18h1v1h-1zM8 19h1v1h-1zM9 19h1v1h-1zM13 19h1v1h-1zM15 19h1v1h-1zM16 19h1v1h-1zM18 19h1v1h-1zM19 19h1v1h-1zM20 19h1v1h-1zM21 19h1v1h-1zM23 19h1v1h-1zM24 19h1v1h-1zM25 19h1v1h-1zM4 20h1v1h-1zM5 20h1v1h-1zM7 20h1v1h-1zM9 20h1v1h-1zM10 20h1v1h-1zM11 20h1v1h-1zM12 20h1v1h-1zM13 20h1v1h-1zM20 20h1v1h-1zM21 20h1v1h-1zM22 20h1v1h-1zM23 20h1v1h-1zM24 20h1v1h-1zM27 20h1v1h-1zM12 21h1v1h-1zM13 21h1v1h-1zM14 21h1v1h-1zM18 21h1v1h-1zM20 21h1v1h-1zM24 21h1v1h-1zM28 21h1v1h-1zM4 22h1v1h-1zM5 22h1v1h-1zM6 22h1v1h-1zM7 22h1v1h-1zM8 22h1v1h-1zM9 22h1v1h-1zM10 22h1v1h-1zM12 22h1v1h-1zM13 22h1v1h-1zM15 22h1v1h-1zM17 22h1v1h-1zM18 22h1v1h-1zM20 22h1v1h-1zM22 22h1v1h-1zM24 22h1v1h-1zM28 22h1v1h-1zM4 23h1v1h-1zM10 23h1v1h-1zM13 23h1v1h-1zM18 23h1v1h-1zM19 23h1v1h-1zM20 23h1v1h-1zM24 23h1v1h-1zM27 23h1v1h-1zM28 23h1v1h-1zM4 24h1v1h-1zM6 24h1v1h-1zM7 24h1v1h-1zM8 24h1v1h-1zM10 24h1v1h-1zM14 24h1v1h-1zM15 24h1v1h-1zM16 24h1v1h-1zM19 24h1v1h-1zM20 24h1v1h-1zM21 24h1v1h-1zM22 24h1v1h-1zM23 24h1v1h-1zM24 24h1v1h-1zM28 24h1v1h-1zM4 25h1v1h-1zM6 25h1v1h-1zM7 25h1v1h-1zM8 25h1v1h-1zM10 25h1v1h-1zM13 25h1v1h-1zM14 25h1v1h-1zM16 25h1v1h-1zM18 25h1v1h-1zM19 25h1v1h-1zM21 25h1v1h-1zM24 25h1v1h-1zM26 25h1v1h-1zM27 25h1v1h-1zM4 26h1v1h-1zM6 26h1v1h-1zM7 26h1v1h-1zM8 26h1v1h-1zM10 26h1v1h-1zM12 26h1v1h-1zM13 26h1v1h-1zM16 26h1v1h-1zM18 26h1v1h-1zM19 26h1v1h-1zM23 26h1v1h-1zM24 26h1v1h-1zM25 26h1v1h-1zM27 26h1v1h-1zM28 26h1v1h-1zM4 27h1v1h-1zM10 27h1v1h-1zM15 27h1v1h-1zM16 27h1v1h-1zM20 27h1v1h-1zM23 27h1v1h-1zM24 27h1v1h-1zM4 28h1v1h-1zM5 28h1v1h-1zM6 28h1v1h-1zM7 28h1v1h-1zM8 28h1v1h-1zM9 28h1v1h-1zM10 28h1v1h-1zM12 28h1v1h-1zM13 28h1v1h-1zM16 28h1v1h-1zM17 28h1v1h-1zM18 28h1v1h-1zM20 28h1v1h-1zM21 28h1v1h-1zM25 28h1v1h-1zM28 28h1v1h-1z" fill="#1c1814"/></svg>`,
};

/** Keyring's "hello" mascot: the same markup mascot('hello') renders (src/ui/mascot.ts; a test checks). */
const MASCOT_HELLO = `<svg viewBox="0 0 120 160" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" style="display:block;width:100%;height:auto;overflow:visible"><path d="M52 88 H68 V120 H84 V130 H68 V138 H80 V148 H68 V154 a4 4 0 0 1 -4 4 H56 a4 4 0 0 1 -4 -4 Z" fill="var(--sun)" stroke="var(--line)" stroke-width="5" stroke-linejoin="round"/><circle cx="60" cy="54" r="42" fill="var(--sun)" stroke="var(--line)" stroke-width="5"/><circle cx="60" cy="22" r="6.5" fill="var(--paper)" stroke="var(--line)" stroke-width="4"/><circle cx="36" cy="64" r="5" fill="var(--owe)" opacity=".55"/><circle cx="84" cy="64" r="5" fill="var(--owe)" opacity=".55"/><circle cx="47" cy="50" r="5.5" fill="var(--on-colour)"/><circle cx="73" cy="50" r="5.5" fill="var(--on-colour)"/><path d="M45 66 Q60 80 75 64" fill="none" stroke="var(--on-colour)" stroke-width="5" stroke-linecap="round"/><path d="M66 38 l12 -4" stroke="var(--on-colour)" stroke-width="4" stroke-linecap="round"/></svg>`;

const ARROW = `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M4 12h14M13 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.75" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const ICONS = `<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/icon-96.png" type="image/png" sizes="96x96">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/site.webmanifest">`;

/**
 * Shared site header: the tools, the guides and privacy. `current` is 'qr', 'guides' or null, and
 * marks the one honest current page (Split is never current on these pages: it has its own).
 */
const siteHeader = (current) => `<a class="skip" href="#main">Skip to content</a>
<!-- Shared site header: the tools are the navigation (one copy of this markup in every page). -->
<header class="site-header">
  <div class="wrap">
    <a class="logo" href="/" aria-label="Keyring home">
      <svg viewBox="0 0 120 160" aria-hidden="true" focusable="false">
        <path d="M52 88 H68 V120 H84 V130 H68 V138 H80 V148 H68 V154 a4 4 0 0 1 -4 4 H56 a4 4 0 0 1 -4 -4 Z" fill="var(--brass)" stroke="var(--line)" stroke-width="7" stroke-linejoin="round"/>
        <circle cx="60" cy="54" r="42" fill="var(--brass)" stroke="var(--line)" stroke-width="7"/>
        <circle cx="60" cy="22" r="7" fill="var(--paper)" stroke="var(--line)" stroke-width="5"/>
        <circle cx="47" cy="52" r="6" fill="var(--on-accent)"/><circle cx="73" cy="52" r="6" fill="var(--on-accent)"/>
        <path d="M45 67 Q60 81 75 66" fill="none" stroke="var(--on-accent)" stroke-width="6" stroke-linecap="round"/>
      </svg>
      Keyring
    </a>
    <nav class="nav" aria-label="Main">
      <a href="/split" style="--c: var(--brass)">Split</a>
      <a href="/qr" style="--c: var(--pink)"${current === 'qr' ? ' aria-current="page"' : ''}>QR codes</a>
      <a href="/guides"${current === 'guides' ? ' aria-current="page"' : ''}>Guides</a>
      <a href="/privacy">Privacy</a>
    </nav>
  </div>
</header>`;

const SITE_FOOTER = `<!-- Shared site footer -->
<footer class="site-footer">
  <div class="wrap">
    <a class="foot-logo" href="/" aria-label="Keyring home"><svg viewBox="0 0 120 160" aria-hidden="true" focusable="false"><path d="M52 88 H68 V120 H84 V130 H68 V138 H80 V148 H68 V154 a4 4 0 0 1 -4 4 H56 a4 4 0 0 1 -4 -4 Z" fill="#fffcf4" stroke="#1c1814" stroke-width="7" stroke-linejoin="round"/><circle cx="60" cy="54" r="42" fill="#fffcf4" stroke="#1c1814" stroke-width="7"/><circle cx="60" cy="22" r="7" fill="#ffc53d" stroke="#1c1814" stroke-width="5"/><circle cx="47" cy="52" r="6" fill="#1c1814"/><circle cx="73" cy="52" r="6" fill="#1c1814"/><path d="M45 67 Q60 81 75 66" fill="none" stroke="#1c1814" stroke-width="6" stroke-linecap="round"/></svg>Keyring</a>
    <ul class="foot-links">
      <li><a href="/split">Split</a></li>
      <li><a href="/qr">QR codes</a></li>
      <li><a href="/qr/wifi">Wi-Fi QR codes</a></li>
      <li><a href="/guides">Guides</a></li>
      <li><a href="/privacy">How privacy works</a></li>
      <li><a href="https://tally.so/r/PRO5Jb" target="_blank" rel="noopener noreferrer">Feedback</a></li>
      <li><a href="https://github.com/TheJamieBell/Keyring" target="_blank" rel="noopener noreferrer">Source code</a></li>
    </ul>
    <p class="foot-note">No accounts, no ads, no cookies. We count anonymous totals only.</p>
    <p class="foot-copy">© 2026 Keyring</p>
  </div>
</footer>`;

/** A tool tag (the homepage's tag markup), used to close every guide. */
const toolTag = (tool, { href, title, text, label }) => `<a class="tag" href="${href}" data-cta="${tool}" style="--c: var(--${TOOL[tool].colour})">
        <div class="tag__copy">
          <h2 class="tag__name">${esc(title)}</h2>
          <p>${esc(text)}</p>
          <span class="btn btn--primary">${esc(label)}</span>
        </div>
        <div class="tag__demo" aria-hidden="true">
          ${DEMO[tool]}
        </div>
      </a>`;

/* ---------- Guide pages ---------- */

function page(g) {
  const url = `${SITE}/guides/${g.slug}`;
  const tool = toolOf(g);
  const t = { ...TOOL[tool], ...g };
  const others = guides.filter((o) => o.slug !== g.slug && toolOf(o) === tool);
  const ld = [
    {
      '@context': 'https://schema.org', '@type': 'Article', headline: g.title, description: g.description, url, mainEntityOfPage: url, image: TOOL[tool].image,
      author: { '@type': 'Organization', name: 'Keyring' }, publisher: { '@type': 'Organization', name: 'Keyring', url: SITE },
    },
    faqLd(g.faq.map(([q, a]) => ({ q, a }))),
    crumbsLd([['Keyring', '/'], ['Guides', '/guides'], [g.title, `/guides/${g.slug}`]]),
  ];
  return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="referrer" content="no-referrer">
<title>${esc(g.metaTitle)}</title>
<meta name="description" content="${esc(g.description)}">
<link rel="canonical" href="${url}">
${ICONS}
<meta property="og:type" content="article">
<meta property="og:site_name" content="Keyring">
<meta property="og:title" content="${esc(g.title)}">
<meta property="og:description" content="${esc(g.description)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${TOOL[tool].image}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(g.title)}">
<meta name="twitter:card" content="summary_large_image">
<script type="application/ld+json">${json(ld)}</script>
<!-- Generated by scripts/build-guides.mjs from scripts/guides.json. Edit the JSON, not this file. -->
${BEACON}
<script type="module" src="/src/home/guide.ts"></script>
</head>
<body data-guide="${esc(g.slug)}">
${siteHeader('guides')}
<main id="main" tabindex="-1" class="wrap guide" style="--c: var(--${TOOL[tool].colour})">
  <article>
    <nav class="crumbs" aria-label="Breadcrumb"><a class="crumbs__tool" href="/guides">Guides</a></nav>
    <h1>${esc(g.title)}</h1>
    <p class="guide__intro">${esc(g.intro)}</p>
    <div class="guide__start"><a class="btn btn--primary" href="${t.ctaHref}" data-cta="${tool}">${esc(t.ctaLabel)}</a><span class="guide__note">${esc(t.ctaNote)}</span></div>

    <h2>Step by step</h2>
    <ol class="guide__steps">
${g.steps.map(([h, p]) => `      <li><h3>${esc(h)}</h3><p>${esc(p)}</p></li>`).join('\n')}
    </ol>

    <section class="guide__example" aria-labelledby="example-title">
      <h2 id="example-title">${esc(g.exampleTitle)}</h2>
      <ul class="guide__lines">
${g.example.map((x) => `        <li>${esc(x)}</li>`).join('\n')}
      </ul>
      <p class="guide__result">${ARROW}<span>${esc(g.exampleResult)}</span></p>
    </section>

    <h2>Tips</h2>
    <ul class="guide__tips">
${g.tips.map((x) => `      <li>${esc(x)}</li>`).join('\n')}
    </ul>

    <h2>Questions people ask</h2>
    <div class="faq">
${g.faq.map(([q, a]) => `      <details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('\n')}
    </div>
  </article>

  <section class="guide__tag" aria-label="Try the tool">
    ${toolTag(tool, { href: t.ctaHref, title: t.ctaTitle, text: t.ctaText, label: t.ctaLabel })}
  </section>

  <nav class="guide__more" aria-label="More guides">
    <h2>More guides</h2>
    <ul>
${others.map((o) => `      <li><a href="/guides/${o.slug}">${esc(o.title)}</a></li>`).join('\n')}
      <li class="guide__all"><a href="/guides">All guides</a></li>
    </ul>
  </nav>
</main>
${SITE_FOOTER}
</body>
</html>
`;
}

for (const g of guides) {
  mkdirSync(`guides/${g.slug}`, { recursive: true });
  writeFileSync(`guides/${g.slug}/index.html`, page(g));
}

/* ---------- Guides hub (/guides) ---------- */

function hub() {
  const url = `${SITE}/guides`;
  const title = 'Guides: splitting costs and QR codes, in plain English · Keyring';
  const description = 'Plain-English guides to splitting trip and house costs fairly, and to QR codes that keep working. Worked examples, no sign-up needed.';
  const ordered = TOOL_ORDER.flatMap((tool) => guides.filter((g) => toolOf(g) === tool));
  const ld = [
    { '@context': 'https://schema.org', '@type': 'CollectionPage', name: 'Guides', description, url, isPartOf: { '@type': 'WebSite', name: 'Keyring', url: SITE } },
    { '@context': 'https://schema.org', '@type': 'ItemList', itemListElement: ordered.map((g, i) => ({ '@type': 'ListItem', position: i + 1, url: `${SITE}/guides/${g.slug}`, name: g.title })) },
    crumbsLd([['Keyring', '/'], ['Guides', '/guides']]),
  ];
  const sections = TOOL_ORDER.map((tool) => {
    const list = guides.filter((g) => toolOf(g) === tool);
    if (!list.length) return '';
    return `  <section class="hub__section" style="--c: var(--${TOOL[tool].colour})" aria-labelledby="hub-${tool}">
    <h2 id="hub-${tool}">${esc(TOOL[tool].section)}</h2>
    <ul class="hub__list">
${list.map((g) => `      <li><a class="hub__item" href="/guides/${g.slug}"><span class="hub__title">${esc(g.title)}</span><span class="hub__desc">${esc(g.description)}</span></a></li>`).join('\n')}
    </ul>
  </section>`;
  }).filter(Boolean).join('\n\n');
  return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="referrer" content="no-referrer">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${url}">
${ICONS}
<meta property="og:type" content="website">
<meta property="og:site_name" content="Keyring">
<meta property="og:title" content="Guides · Keyring">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${SITE}/og-home.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Keyring guides">
<meta name="twitter:card" content="summary_large_image">
<script type="application/ld+json">${json(ld)}</script>
<!-- Generated by scripts/build-guides.mjs from scripts/guides.json. Edit the JSON, not this file. -->
${BEACON}
<script type="module" src="/src/home/guide.ts"></script>
</head>
<body data-page="guides">
${siteHeader('guides')}
<main id="main" tabindex="-1" class="wrap hub">
  <header class="hub__head">
    <h1>Guides</h1>
    <p class="hub__lede">Short, practical guides with worked examples. Each one ends with the tool, free and with no sign-up.</p>
  </header>

${sections}
</main>
${SITE_FOOTER}
</body>
</html>
`;
}
writeFileSync('guides/index.html', hub());

/* ---------- Guide slugs (for the analytics allowlist, without bundling every guide's text) ---------- */

writeFileSync('src/content/guide-slugs.json', `${JSON.stringify(guides.map((g) => g.slug), null, 2)}\n`);

/* ---------- Sitemap ---------- */

mkdirSync('public', { recursive: true });
const urls = ['/', '/split', '/qr', '/qr/wifi', '/guides', ...guides.map((g) => `/guides/${g.slug}`), '/privacy'];
writeFileSync(
  'public/sitemap.xml',
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${SITE}${u}</loc></url>`).join('\n')}\n</urlset>\n`,
);

/* ---------- llms.txt ---------- */

writeFileSync(
  'public/llms.txt',
  `# Keyring

> Keyring (https://keyring.site) is a growing set of free, privacy-first everyday tools that work without sign-ups, emails or accounts. Promise: no sign-up, no accounts, no ads, no cookies. Split groups are end-to-end encrypted; QR codes are made on the device.

## Keyring Split (live)

Keyring Split (https://keyring.site/split) is a free group expense splitter for trips, house shares, stag and hen dos, ski trips, societies and nights out.

- Joining takes one tap: the organiser shares one link, and each person opens it and taps their name. No app, no account, no email.
- Costs can be typed naturally, e.g. "48 dinner, everyone except Jo".
- It works out each person's share to the penny and the fewest transfers that settle everyone. Each person sees their own next step and how it was worked out.
- End-to-end encrypted: the group is encrypted in the browser (AES-GCM) and the key is in the link's # fragment, which is never sent to the server. The server stores only ciphertext.
- Groups delete themselves after 30 days untouched; the organiser can delete a group instantly.
- Free, no ads, no cookies. Usage is counted only as anonymous daily totals.
- Costs can be in any of 30 currencies; they're converted into the group's currency with the European Central Bank's daily rate, or the rate the payer's bank charged. The rate is saved with the cost.
- Not yet supported: receipt scanning, itemised bills.

## Keyring QR (live)

Keyring QR (https://keyring.site/qr) makes free QR codes for links, Wi-Fi and text.

- Static codes: the link goes straight into the code, so it never expires and can't be switched off. No redirect, and scans never touch Keyring.
- Made entirely in the browser; what people type (including Wi-Fi passwords) never leaves their device.
- Colours and square styles, with a built-in check that the code scans before download. PNG and SVG downloads.
- Trade-offs: the destination can't be changed after printing, and there are no scan counts.
- Wi-Fi QR codes (guests join without typing the password): https://keyring.site/qr/wifi

## How privacy works

- Split groups are encrypted in the browser with AES-GCM before they're saved. The key is in the link's # fragment, which browsers never send to the server, so the server only ever holds ciphertext.
- Each save is padded to the nearest 1 KiB, so its exact size doesn't give anything away.
- Groups are deleted after 30 days untouched, or straight away when the person who started the group ends it.
- QR codes are made in the browser. What people type is never sent anywhere.
- Usage is counted only as anonymous daily totals of named actions, with nothing attached about the person, group or device. Cloudflare Web Analytics (cookie-less) counts visits to the homepage, the guides and the 404 page only.
- Open source under AGPL-3.0: https://github.com/TheJamieBell/Keyring
- Full detail, and how to check it yourself: https://keyring.site/privacy

## Guides

Guides index: https://keyring.site/guides

${guides.map((g) => `- [${g.title}](${SITE}/guides/${g.slug})`).join('\n')}

## Coming soon

CV builder, PDF tools, image converter, photo privacy, invoice maker, Secret Santa. All designed to run on the user's device where possible.

## More

- Privacy: https://keyring.site/privacy
`,
);

/* ---------- Split page: FAQ structured data, between markers ---------- */

const splitPath = 'split/index.html';
let split = readFileSync(splitPath, 'utf8');
const block = `<!--FAQ-LD--><script type="application/ld+json">${json(faqLd(faq))}</script><!--/FAQ-LD-->`;
split = /<!--FAQ-LD-->[\s\S]*?<!--\/FAQ-LD-->/.test(split)
  ? split.replace(/<!--FAQ-LD-->[\s\S]*?<!--\/FAQ-LD-->/, () => block)
  : must(split, '<meta name="twitter:card"', `${block}\n<meta name="twitter:card"`, 'the twitter:card meta on the Split page');

/* ---------- Split page: static content inside <div id="app"> ----------
   Real text before (or without) JavaScript, for search engines, link previews and AI crawlers.
   Built from the same files the app renders, so they can't drift. The app replaces it when it
   starts. The Worker removes it from group links (/g/...), which are served from this same file. */

const about = JSON.parse(readFileSync('src/content/split-about.json', 'utf8'));
// The worked example's sentences. src/content/example.ts builds the same ones; a test checks they match.
const ex = about.example;
const pounds = (p) => `£${p % 100 ? (p / 100).toFixed(2) : p / 100}`;
const names = (list) => (list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list[0]);
const exCosts = ex.costs.map((c) => `${c.paidBy} paid ${pounds(c.amount)} for ${c.what}, split between ${c.among.length === ex.people.length ? 'everyone' : names(c.among)}.`);
const exShares = `Each person's share: ${names(ex.people.map((n) => `${n} ${pounds(ex.shares[n])}`))}.`;
const exTransfers = ex.transfers.map((t) => `${t.from} pays ${t.to} ${pounds(t.amount)}.`);
const staticSplit = `<!--SPLIT-STATIC--><main class="page prerender" id="prerender">
<header class="topbar"><a class="wordmark" href="/"><span class="mascot">${MASCOT_HELLO}</span>Keyring</a><nav class="topnav" aria-label="Main"><a href="/split" aria-current="page" style="--c: var(--sun)">Split</a><a href="/qr" style="--c: var(--bubblegum)">QR codes</a><a href="/guides">Guides</a><a href="/privacy">Privacy</a></nav></header>
<div class="stack create"><h1>${esc(about.title)}</h1>
<p class="lede">${esc(about.lede)}</p></div>
<section class="about stack" aria-labelledby="about-title">
<h2 id="about-title">How the expense splitter works</h2>
<ol class="about__steps">
${about.steps.map(([b, t]) => `<li><b>${esc(b)}</b>${esc(t)}</li>`).join('\n')}
</ol>
<div class="about__example stack">
<h2>${esc(ex.title)}</h2>
<p>${esc(ex.intro)}</p>
<ul class="about__list">
${exCosts.map((t) => `<li>${esc(t)}</li>`).join('\n')}
</ul>
<p>${esc(exShares)}</p>
<h3>To settle up</h3>
<ol class="about__list">
${exTransfers.map((t) => `<li>${esc(t)}</li>`).join('\n')}
</ol>
<p class="muted">${esc(ex.outro)}</p>
</div>
<h2>Questions</h2>
<div class="stack">
${faq.map(({ q, a }) => `<details class="fold"><summary><span>${esc(q)}</span></summary><p class="muted">${esc(a)}</p></details>`).join('\n')}
</div>
<h2>Guides</h2>
<ul class="about__guides">
${guides.filter((g) => toolOf(g) === 'split').map((g) => `<li><a href="/guides/${g.slug}">${esc(g.title)}</a></li>`).join('\n')}
</ul>
</section>
<footer class="foot"><a class="foot__logo" href="/"><span class="mascot">${MASCOT_HELLO}</span>Keyring</a><div class="foot__links"><a href="/split">Split</a><a href="/qr">QR codes</a><a href="/qr/wifi">Wi-Fi QR codes</a><a href="/guides">Guides</a><a href="/privacy">How privacy works</a><a href="https://tally.so/r/PRO5Jb" target="_blank" rel="noopener noreferrer">Feedback</a><a href="https://github.com/TheJamieBell/Keyring" target="_blank" rel="noopener noreferrer">Source code</a></div><p class="foot__note">No accounts, no ads, no cookies. We count anonymous totals only.</p><p class="foot__note">© 2026 Keyring</p></footer>
</main><!--/SPLIT-STATIC-->`;
split = /<!--SPLIT-STATIC-->[\s\S]*?<!--\/SPLIT-STATIC-->/.test(split)
  ? split.replace(/<!--SPLIT-STATIC-->[\s\S]*?<!--\/SPLIT-STATIC-->/, () => staticSplit)
  : must(split, '<div id="app"></div>', `<div id="app">${staticSplit}</div>`, 'the empty #app on the Split page');
writeFileSync(splitPath, split);

/* ---------- Homepage: guide links between <!--HOME-GUIDES--> markers (if present) ---------- */

if (existsSync('index.html')) {
  const home = readFileSync('index.html', 'utf8');
  const marker = /<!--HOME-GUIDES-->[\s\S]*?<!--\/HOME-GUIDES-->/;
  if (marker.test(home)) {
    const picks = TOOL_ORDER.flatMap((tool) => guides.filter((g) => toolOf(g) === tool).slice(0, 2));
    const links = `\n<ul class="guide-links">\n${picks
      .map((g) => `<li><a class="guide-link" href="/guides/${g.slug}" style="--c: var(--${TOOL[toolOf(g)].colour})"><span class="guide-link__tool">${TOOL[toolOf(g)].name}</span><span class="guide-link__title">${esc(g.title)}</span></a></li>`)
      .join('\n')}\n</ul>\n`;
    writeFileSync('index.html', home.replace(marker, () => `<!--HOME-GUIDES-->${links}<!--/HOME-GUIDES-->`));
  }
}

/* ---------- QR page: FAQ structured data and the visible FAQ, from src/qr/faq.json ---------- */

const details = (items) => items.map(({ q, a }) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('\n');
const qrFaq = JSON.parse(readFileSync('src/qr/faq.json', 'utf8'));
const qrPath = 'qr/index.html';
let qr = readFileSync(qrPath, 'utf8');
const qrBlock = `<!--FAQ-LD--><script type="application/ld+json">${json(faqLd(qrFaq))}</script><!--/FAQ-LD-->`;
qr = /<!--FAQ-LD-->[\s\S]*?<!--\/FAQ-LD-->/.test(qr)
  ? qr.replace(/<!--FAQ-LD-->[\s\S]*?<!--\/FAQ-LD-->/, () => qrBlock)
  : must(qr, '<meta name="twitter:card"', `${qrBlock}\n<meta name="twitter:card"`, 'the twitter:card meta on the QR page');
const QR_FAQ = /<!--QR-FAQ-->[\s\S]*?<!--\/QR-FAQ-->/;
if (QR_FAQ.test(qr)) qr = qr.replace(QR_FAQ, () => `<!--QR-FAQ-->\n${details(qrFaq)}\n<!--/QR-FAQ-->`);
writeFileSync(qrPath, qr);

/* ---------- The Wi-Fi QR page: the same tool as /qr, opened on Wi-Fi, with its own intro, about and FAQ ---------- */

const wifiFaq = JSON.parse(readFileSync('src/qr/faq-wifi.json', 'utf8'));
const wifiLd = [
  {
    '@context': 'https://schema.org', '@type': 'WebApplication', name: 'Keyring Wi-Fi QR code generator', url: `${SITE}/qr/wifi`,
    applicationCategory: 'UtilitiesApplication', operatingSystem: 'Any (web browser)',
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'GBP' }, isAccessibleForFree: true,
    description: 'Make a QR code guests scan to join your Wi-Fi. Made on your device, so the network name and password never leave it.',
  },
  crumbsLd([['Keyring', '/'], ['QR codes', '/qr'], ['Wi-Fi QR codes', '/qr/wifi']]),
];
let wifi = qr;
const edits = [
  [/<title>[^<]*<\/title>/, '<title>Free Wi-Fi QR Code Generator, Password Stays Private · Keyring</title>', 'the <title>'],
  [/<meta name="description" content="[^"]*">/, '<meta name="description" content="Make a QR code guests scan to join your Wi-Fi without typing the password. Free, no account, and made on your device, so your password never leaves it.">', 'the meta description'],
  ['<link rel="canonical" href="https://keyring.site/qr">', '<link rel="canonical" href="https://keyring.site/qr/wifi">', 'the canonical link'],
  ['<meta property="og:url" content="https://keyring.site/qr">', '<meta property="og:url" content="https://keyring.site/qr/wifi">', 'og:url'],
  [/<meta property="og:title" content="[^"]*">/, '<meta property="og:title" content="Keyring Wi-Fi QR codes: guests join without the password">', 'og:title'],
  [/<meta property="og:description" content="[^"]*">/, '<meta property="og:description" content="Guests scan to join your Wi-Fi without typing the password. Free, no sign-up, and made on your device, so the password never leaves it.">', 'og:description'],
  [/<script type="application\/ld\+json">\{"@context":"https:\/\/schema\.org","@type":"WebApplication"[^\n]*?<\/script>/, `<script type="application/ld+json">${json(wifiLd)}</script>`, 'the WebApplication structured data'],
  ['<body data-page="qr">', '<body data-page="qr-wifi" data-start="wifi">', 'the QR <body> tag'],
  [/<!--FAQ-LD-->[\s\S]*?<!--\/FAQ-LD-->/, `<!--FAQ-LD--><script type="application/ld+json">${json(faqLd(wifiFaq))}</script><!--/FAQ-LD-->`, 'the FAQ-LD markers'],
  [/<!--QR-INTRO-->[\s\S]*?<!--\/QR-INTRO-->/, `<!--QR-INTRO-->
  <div class="qr__intro">
    <nav class="crumbs" id="qr-crumbs" aria-label="Breadcrumb" style="--c: var(--pink)"><a class="crumbs__tool" href="/qr">QR codes</a> <span aria-hidden="true">/</span> <span aria-current="page">Wi-Fi QR codes</span></nav>
    <h1>Make a Wi-Fi QR code</h1>
    <p class="qr__lede">Guests point their phone camera at the code and join your Wi-Fi, no typing. Made on this device: your network name and password never leave it.</p>
  </div>
  <!--/QR-INTRO-->`, 'the QR-INTRO markers'],
  [/<!--QR-ABOUT-->[\s\S]*?<!--\/QR-ABOUT-->/, `<!--QR-ABOUT-->
  <section class="qr__about">
    <h2>Where a Wi-Fi code helps</h2>
    <ul class="guide__tips">
      <li><b>Holiday lets and Airbnbs:</b> put it in the welcome book or on the fridge.</li>
      <li><b>Cafés, pubs and salons:</b> on the counter or the menu, ideally for a guest network.</li>
      <li><b>Shared houses:</b> new housemates and visitors join without asking.</li>
      <li><b>Home:</b> stick one by the router for when friends visit.</li>
    </ul>
    <p>Want a code for a link or text instead? <a href="/qr">Make any QR code</a>.</p>
    <nav class="qr__more" aria-labelledby="qr-more-title">
      <h3 id="qr-more-title">More guides</h3>
      <ul>
        <li><a href="/guides/why-did-my-qr-code-stop-working">Why did my QR code stop working?</a></li>
        <li><a href="/guides/static-vs-dynamic-qr-codes">Static vs dynamic QR codes</a></li>
      </ul>
    </nav>
    <h2>Questions</h2>
    <div class="faq" id="qr-faq"><!--QR-FAQ-->
${details(wifiFaq)}
<!--/QR-FAQ--></div>
  </section>
  <!--/QR-ABOUT-->`, 'the QR-ABOUT markers'],
  ['<!-- No analytics scripts on this page', '<!-- Generated from qr/index.html by scripts/build-guides.mjs. Edit those, not this file. -->\n<!-- No analytics scripts on this page', 'the "No analytics scripts" comment'],
];
for (const [find, repl, what] of edits) wifi = must(wifi, find, repl, `${what} in qr/index.html (for the Wi-Fi page)`);
mkdirSync('qr/wifi', { recursive: true });
writeFileSync('qr/wifi/index.html', wifi);

console.log(`guides: ${guides.length} (+ hub), sitemap urls: ${urls.length}`);
