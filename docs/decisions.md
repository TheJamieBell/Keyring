# Decisions

## 2026-11-24: style guide v0.1 signed off

All five open questions accepted as proposed:

1. Type: Bricolage Grotesque (display, money) with Figtree (body), self-hosted.
2. Group colours: sun, sky, bubblegum, tangerine, pistachio, lilac.
3. Dark mode: cream outlines with muted tan hard shadows.
4. Mascot: a key whose round bow is its face. Final drawing still to do; current SVG is the placeholder.
5. Emoji: kept for the group emoji. Cost rows use the title's first letter in a tile rather than emoji.

## 2026-11-24: sync security beyond the plan

- Writes need a token derived from the link key; the server stores only its SHA-256 hash. Knowing the group ID alone (e.g. from a log) is not enough to overwrite.
- Ending a session needs a separate owner token kept only on the creator's device.
- Stored ciphertext is padded to 1 KiB steps; the group ID is bound as AES-GCM additional data.
- KV is eventually consistent, so rev checks are best-effort. Edits are saved as re-appliable operations on top of the latest version, so a conflict means retry, not data loss. Move to a Durable Object if near-simultaneous writes ever drop changes.

## 2026-11-24: one Worker instead of Pages + Worker

Cloudflare's dashboard now steers new sites to Workers with static assets, and Pages was hard to find. The `keyring-sync` Worker serves the built site from `dist/` and handles `/api/*`. Same origin means no cross-site requests in production. Still free; static file requests don't run the Worker.

## 2026-11-25: Keyring homepage

- `/` is the Keyring homepage; Split moved to `/split` as the real app (not a placeholder), with `/g/*` links unchanged.
- Hosting stays on the single Worker, not Pages.
- The homepage uses its own tokens (`src/home/home.css`): paper #F6F1E7, brass #FFC93C, 3px outlines, Bricolage Grotesque + DM Sans. Split still uses its signed-off tokens (Figtree, 2.5px outlines). Aligning the two is a follow-up.

## 2026-11-26: "everyone" includes people who join later

A cost split with everyone, or everyone except a few named people, is stored as `everyoneExcept` and shared by whoever is in the group now, including later joiners. A cost for named people ("for Priya and me", or when most people are untoggled) stays fixed. Costs saved before this change keep their fixed list. Trade-off: someone added weeks later shares older "everyone" costs; they can be untoggled when editing.

## 2026-11-26: Split main screen v2

From journey testing (see the "Split App Customer Journey Screens" artifact):
- The main screen leads with your next step (pay someone, get paid, or square) and a "How we got this" breakdown. Your own payments come first; everyone else's balances and payments are folded away.
- Costs: the main screen shows up to 4 costs still being paid back; the rest, including settled ones, are under "See all costs". Tapping a cost shows each person's share and whether they've settled it.
- A cost counts as settled for a person once their money in (bills paid + repayments sent − received) covers their shares, oldest cost first. So adding a new cost never reopens costs that were already paid off.
- The group keeps an activity log (`activity`, max 300 entries) of every add, edit, delete, restore, payment and join. Groups made before this get a log rebuilt from their costs and payments.
- Members record `joinedAt` when someone first picks the name on a phone; the join screen marks those names and asks before a second phone takes one.
- Deleting a cost or payment is instant with Undo, rather than a confirmation step.

## 2026-11-26: anonymous analytics

- Plain daily totals only: (day, event name, count) in one SQLite Durable Object (`worker/src/stats.ts`). No group id, person, device, page address, referrer or IP is stored or sent.
- Event names must be on the allowlist in `src/analytics/events.ts`; the server drops anything else. Homepage searches with no result are kept as cleaned short phrases (anything with @, /, links or 4+ digits is thrown away).
- The browser batches names to `/api/e` every few seconds. Do Not Track / Global Privacy Control = nothing sent (checked in the browser and on the server).
- Server-side counts: groups created, opened (first load only, marked with `X-Keyring-Open`), saved, ended, conflicts, too large, rate limited.
- Private dashboard at `/stats`, data from `/api/stats` behind the `STATS_KEY` secret. Without the secret the API is off.
- Cloudflare Web Analytics runs on the homepage, the 404 page and the guides only, never on Split or QR pages. (Updated 7 Dec 2026: the guides had it since they launched; this line said homepage and 404 only.)

## 2026-11-29: stats are public, search text dropped

- `/stats` ("Keyring in numbers") is public: no key. `/api/stats` serves the totals, cached 5 minutes, for fixed periods only (14, 60 or 180 days).
- Search phrases are no longer collected. Only "a search found nothing" is counted; what people type never leaves their device. Any stored phrases are dropped by the Stats object on its next start.
- The homepage footer links to the stats ("Our numbers").

## 2026-11-30: "don't count this device"

The stats page has a per-browser switch (localStorage `keyring.nocount`). When on, `track()` sends nothing and API calls carry `X-Keyring-No-Count: 1`, so the server skips its own counts too. It doesn't affect Cloudflare Web Analytics on the homepage.

## 2026-11-30: search and AI-search basics

- Clean URLs (`/split`, `/guides/...`, no trailing slash) to match canonical links; the Worker fetches `/split` for group pages.
- Guides are generated static pages from `scripts/guides.json` (`scripts/build-guides.mjs`, runs before every build), with Article + FAQ markup. The same script writes the sitemap and the Split page's FAQ markup from `src/content/split-faq.json`.
- `/split` shows "How it works", the FAQ and guide links below the create form.
- `public/llms.txt` describes Keyring for AI assistants. Keyword plan in `docs/seo-keywords.md`.
- keyring.site was previously owned; Google had crawled old content in June 2026. Search Console verified (personal account) and re-indexing requested on 30 Nov.

## 2026-12-02: Keyring QR (second tool)

- Live at `/qr`. Static codes only: the content goes straight into the pattern, so codes never expire and nothing passes through Keyring. No redirects, no scan counts.
- Made entirely in the browser with `qrcode-generator` (MIT); text is encoded as UTF-8 (the library's default drops non-Latin-1). Every code is read back with `jsqr` (Apache-2.0, loaded only when needed) before download, and the page says if phones may struggle.
- Kinds: link (adds https:// when missing), Wi-Fi (standard `WIFI:` format with escaping), text. Looks: 6 colour presets plus custom colours, square/rounded/dots (styled shapes fill their whole square; gaps broke scanning). Downloads: PNG (about 1024px), SVG, copy image.
- No third-party scripts on `/qr` (a test enforces it). Anonymous counts only: page views, downloads by format and kind, copies, failed scan checks.
- Next for QR: contact cards, a logo in the middle, an A4 sheet of codes.

## 2026-12-02: positioning after competitor research

- Titles lead with what competitors don't claim: "Free Encrypted Bill Splitter for Groups, No Account", "Free Private Online Tools, No Account Needed", "Free QR Code Generator: Never Expires, No Tracking".
- QR guides and `/qr/wifi` added. Guides are tool-aware (`tool` in `scripts/guides.json`); `/qr/wifi` is generated from `qr/index.html` (edit that, not the copy).
- Plan and status: `docs/seo-plan.md`.

## 2 Dec 2026: /privacy is its own page

`/privacy` used to be served the Split page's HTML, so search engines saw Split's canonical URL, title and FAQ markup on it. It now has its own `privacy/index.html` (own canonical, title and description, no Split structured data) that loads the same app, which renders the privacy screen. It's a plain static page, so the Worker no longer handles it. Also gave `/stats` a canonical URL and a fuller title and description, and kept every guide title under 65 characters so Google doesn't cut them off.

## 2 Dec 2026: New tools are featured, live tools come first

- A tool can carry `newUntil` (a date) in `src/tools.ts`. Until then it gets a "New" badge on its card and a "Just launched" link at the top of the homepage. Set it about two months after launch; nothing else needs changing when it expires.
- The tool list shows new tools first, then other live tools, then coming soon. Within each group the registry order is kept. Tests cover the ordering.
- QR is new until 31 Jan 2027.

## 2 Dec 2026: Stats are private again

- `/stats` asks for a password, and `/api/stats` returns the totals only with the right one (header `X-Stats-Password`). The password is a Cloudflare Worker secret, `STATS_PASSWORD`, never in this repository. With no secret set, the stats stay locked.
- Ten tries a minute per IP (`STATS_LIMITER`). Responses are never cached. The page is `noindex` and out of the sitemap, and the "Our numbers" footer links are gone.
- The privacy page and README no longer say the totals are public. What we count is still fully listed in `src/analytics/events.ts`.

## 2 Dec 2026: Tagged links show where visits came from

- Links like `keyring.site/qr?utm_source=email` (or `?from=reddit`) count `arrived:<source>` once on the homepage, guides, QR and the Split start page. Never on group links.
- Only sources from the fixed `SOURCES` list in `src/analytics/events.ts` are counted, with a few aliases (twitter → x, hackernews → hn). Anything else counts as `other`. Campaign names and other link text are never sent.
- The tag is removed from the address bar straight away, so links people copy and pass on don't carry it.
- Shown on the stats page as "Where tagged links brought people".

## 3 Dec 2026: Stats overhaul, organic search and a report for Claude

- **Where visits come from.** On arrival from outside (not between Keyring pages, not reloads, never on group links), the page counts `arrived:<source>` and `landed:<page>`, plus `search_landing:<page>` for search engines and AI assistants. The source comes from a tagged link first, else from the referrer's host, matched against a fixed list in `src/analytics/source.ts` (Google, Bing, ChatGPT, Reddit and so on); no referrer counts as `direct`, an unknown site as `referral`. Only the fixed name is ever sent, never the address. Look-alike hosts (google.com.evil.example) don't match.
- **Google Search Console** is read by the Worker (`worker/src/gsc.ts`) with a read-only service account whose JSON key is the secret `GSC_SERVICE_ACCOUNT`. `/api/search` sits behind the stats password, returns two 28-day periods (totals, daily, search + page, pages, countries, devices), and is kept in the Worker's cache for 6 hours. We don't store it. Without the key the stats page shows the setup steps.
- **The stats page** now opens with "What to look at": plain rules over the numbers (nearly on page one, on page one but unclicked, climbing, pages with no impressions, sources, funnel drop-offs, wants, errors). They're prompts, not verdicts.
- **"Copy report for Claude"** (and Download) produces a Markdown summary of everything, including Search Console searches with their page and position, for pasting into a chat to get recommendations.

## 3 Dec 2026: Stats password survives deploys

- `keep_vars = true` in `worker/wrangler.toml`, so a variable added in the Cloudflare dashboard isn't removed by the next deploy from GitHub. A Secret is still the right type for `STATS_PASSWORD`.
- Spaces or line breaks around the password are ignored, and the page says plainly when no password is set on the server instead of "That password isn't right".

## 3 Dec 2026: Crawlers aren't counted

- Search engine crawlers (Googlebot renders pages like a browser), link-preview fetchers and automated browsers (headless Chrome, Lighthouse, `navigator.webdriver`) send nothing. Matched on the user agent in `src/analytics/track.ts`, in the browser; the user agent itself is never sent.

## 3 Dec 2026: Costs in other currencies

- **A group has one currency**, chosen when it's started (guessed from the phone's region, GBP otherwise). Only currencies with two decimals can be group currencies, so balances and the exact-total rule stay in pence-style minor units.
- **A cost can be in any of the 30 currencies the European Central Bank publishes.** It's converted when it's added. `Expense.amount` stays the group-currency figure that balances use; the new optional `Expense.fx` keeps what was paid (minor units of that currency: whole yen, cents), the rate and where it came from (`ecb` with its date, or `own`). Older app versions ignore `fx` and still add up correctly. It's saved through the existing `putExpense` op.
- **Rates are fixed once added.** Editing a cost keeps its stored rate unless the currency changes, so balances never drift as rates move.
- **"What it cost in GBP, if your bank shows it"** overrides the ECB rate, so the figure can match a statement exactly.
- **Rates come from `/api/rates`** on our own Worker, which reads the ECB's daily XML and caches it (6 hours, with a week-old fallback). Everyone gets the same list; nothing about a group is sent, and nothing is counted. The phone only asks for it when a cost in another currency is being entered.
- **Quick add** reads currencies next to the amount: symbols (€48, ¥3000), codes (USD 20, 20usd) and words (48 euros, 3000 yen). "$" means the group's own dollar when the group uses one. A typed currency picks it in the form; a plain number keeps whatever is picked, and a new cost starts in the currency of the last one added.

## 4 Dec 2026: Static content for /split, and an accurate homepage

- **/split has real text before JavaScript.** `scripts/build-guides.mjs` writes the page's heading, "How Keyring Split works", every FAQ answer and the Split guides into `<div id="app">` in `split/index.html`, between `<!--SPLIT-STATIC-->` markers. It's built from the same files the app renders (`src/content/split-about.json`, `split-faq.json`, `scripts/guides.json`), so the two can't drift, and the app replaces it when it starts. A test (`src/static-html.test.ts`) checks the copy matches.
- **Group links never carry it.** `/g/*` is served from the same file; the Worker removes `#prerender` with `HTMLRewriter` before sending it, alongside the existing `noindex` header. The static block has no scripts, forms or group data.
- **Homepage says what's true today.** Two live tools (Split and QR codes), everything else planned; free and open source; no accounts, ads or tracking of individuals. Removed the FAQ lines about one-off unlocks and Stripe payments (nothing is for sale). Fallback tool cards in `index.html` are outside `<noscript>` so crawlers read them; a test keeps them matching the live tools in `src/tools.ts`.

## 4 Dec 2026: Split page aims at "expense splitter" and "who owes who"

- **Title is now "Free Bill & Expense Splitter for Groups, No Sign-Up · Keyring"** (replaces "Free Encrypted Bill Splitter for Groups, No Account"). People search for "expense splitter", "bill splitter" and "no sign-up", not "encrypted". Encryption stays in the description, the lede, the FAQ and the schema, where it reassures without taking title space. Set in `split/index.html` and `src/main.ts`.
- **A worked example ("Who owes who") sits under the steps**, in the static page and the app. Its figures live in `src/content/split-about.json`; a test runs them through the real `expenseShares`, `netBalances` and `simplifyDebts`, so the example can never show sums the app wouldn't produce.
- **Expiry is described as "30 days untouched"** everywhere. The 30-day timer restarts on every save (`expirationTtl` on each PUT in `worker/src/handler.ts`), so "deletes itself after 30 days" was wrong for groups in use.
- **No new landing pages for now.** The Splitwise and holiday searches already have guides with worked examples (`/guides/splitwise-alternative-no-sign-up`, `/guides/split-holiday-costs`). Another page aimed at the same terms would compete with them.

## 7 Dec 2026: One look across the site ("tags on a ring")

From the design audit, approved after a preview.

- **One set of tokens: the signed-off style guide's.** `src/home/home.css` (homepage, QR, guides, 404) now uses the same values as `src/styles/keyring.css`: paper, ink, colours, 2.5px outlines, 14px and 10px corners. Figtree is the body font everywhere; DM Sans is removed. This closes the "aligning the two" follow-up from 25 Nov. The two files still hold their own copies of the values; merging them into one import is a later tidy-up.
- **Tools are the navigation.** Every page has the same header (Split · QR codes · Privacy, the current one underlined in its colour) and the same footer. Inside a group, the header stays just the wordmark so the group is the focus.
- **The homepage leads with the live tools.** Each live tool is a "tag": its outline in the tool's colour (Split sun, QR bubblegum), a punched hole, and a real example (a balance card in HTML, a QR code that scans to keyring.site/qr). Tags are the only cards on the site. Planned tools are one "Coming next" list with "I want this" votes. Removed: the pills, the dark three-column band, the step cards, the comparison table, the closing banner and the tool search. That ends the "search found nothing" count; bring search back when there are enough live tools to need it. The `#tools`, `#how`, `#promise` and `#faq` anchors still work.
- **Shadows mean "you can press this".** Hard offset shadows stay on buttons, toggles and tool tags only. Questions are one flat ruled list everywhere; guide steps and examples are flat too.
- **Privacy wording is exact.** Footers say "No accounts, no ads, no cookies. We count anonymous totals only." instead of "No tracking. No trace.", and "Do you track me?" opens with "Not as a person." A test keeps "No tracking" and "No trace" out of the homepage body.
- **No eyebrow labels on site pages.** The emoji in Split's "locked with a key" note is now a drawn padlock (decision 5). Toasts sit at the top of the screen, clear of the payment rows. The member row fades at its edge to show it scrolls. Stacked links are at least 44px tall.
- Titles, descriptions, canonicals, structured data and URLs are unchanged.

## 11 Dec 2026: Growth dashboard and report

The private `/stats` page and its report, extended for growth decisions. Details in `docs/stats.md`.

- **Still anonymous daily totals only.** New counts are bounded variants (source kind × landing page, allowlisted campaign labels, link placement, QR type, fixed error reasons). No identifiers, cookies, hourly buckets, referrer addresses, query strings or typed text. Unlisted campaign labels count as "other".
- **"Not measured" is not zero.** The browser sends the version of the event list (one number, the same for everyone); the Worker keeps the first day each version arrived. Newer events show as "not measured" before that day.
- **Success means success.** Link copies count after the clipboard write; a completed share sheet is its own count and is described as "the phone reported a share", not a sent link; joins count once the name is claimed; QR exports count after the file or image is produced, with the scan-check state of that code; a QR code counts as "made" once per type per page load after typing settles.
- **No rolling 24 hours.** Counts are daily; hourly counts at this volume could reveal when one person used the site. "Last N days" are complete days ending yesterday; today is shown as partial.
- **Targets and dated notes are private settings** in the `STATS_CONFIG` Worker secret, returned only with the password. They are not in this public repository.
- **Observations compare separate totals as separate totals.** They never claim drop-off, conversion or cause, and stay quiet or say "small sample" below configurable thresholds.
- **Search Console adds 7- and 90-day windows, search-only totals, new and lost searches, brand classification and read-only URL inspection** of the public pages. "keyring" alone counts as ambiguous, not branded. Nothing is submitted to Google.
- **Privacy page** now lists the new counts, and no longer mentions the homepage search box (removed on 7 Dec).
