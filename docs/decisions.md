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

## 26 Dec 2026: Site craft pass (proof, tags and one finish everywhere)

From a four-reviewer audit (first impression, identity, persuasion, SEO and performance). It works inside the approved 7 Dec "tags on a ring" identity and is not a rebrand.

- **Homepage tells you why, then proves it.** The H1 stays "Handy little tools. No sign-up." The lede now names both tools and the promise ("built so we can't see what you put in"). Under it, three flat proofs with drawn icons: Split groups are end-to-end encrypted, QR codes are made on your device, and every line is open source (on one line from 1200px wide). At 900px and wider the hero shows the mascot key on a split ring with a sun tag and a pink tag. It swings once on load and doesn't move under reduced motion.
- **Tags are real tags.** A punched eyelet with a washer in the tool colour, a small swing on hover (pointer devices only, none under reduced motion), and the button in the tool's own colour (Split sun, QR bubblegum). The demos now stay on phones in a compact form (the Split demo shows only the "You're owed" total there). Each tag carries two true facts and a time note ("About a minute. No app." / "Ready in seconds. No account.").
- **New homepage order:** tools, then How Split works (#how, three flat drawn steps), What we can't see (#promise, three claims each with a link to proof), Guides, Questions (#faq), Coming next. **next_seen baseline changes on the day this ships**, because the list now sits lower on the page. Compare "I want this" against next_seen only from that date. Coming next rows show the registry's "Instead of…" line, and votes say "Noted, thanks". There are no new events.
- **The FAQ answers real objections first:** "What's the catch?", friends needing an app, whether we can see contents, whether QR codes stop working. "Do you track me?" stays word for word, apart from now naming the 404 page as one of the pages with the Cloudflare counter. Removed: "Do my files get uploaded?" (no live tool takes files).
- **Share card and head wording.** og-home.png is redrawn with only the live tools as tags and no "No trace". The home og:title is "Keyring: handy little tools. No sign-up." The WebSite JSON-LD, the manifest and llms.txt drop "Nothing we can read. Nothing left behind." The home JSON-LD is an @graph that adds an Organization.
- **QR title is a justified SEO wording change:** "Free QR Code Generator: Never Expires, No Sign-Up · Keyring" (was "…No Tracking"). Descriptions say "scans never touch Keyring" or "scans are never counted". Watch Search Console for the /qr query mix over the next four weeks.
- **QR page.** The preview is a pink tag (eyelet, no shadow: you can't press it as a whole) with a full-colour example and an "Example" sticker. Downloads appear once there's a code, and the scan check shows as a "Checked: it scans" stamp. Phones get a sticky download bar while the preview is off screen. The decoder is prefetched on idle, so the airplane-mode check on /privacy works as written. /qr/wifi paints in its Wi-Fi state, which fixes the 0.115 CLS.
- **FAQs are pre-rendered on /qr and /qr/wifi** between `<!--QR-FAQ-->` markers, filled by `scripts/build-guides.mjs`, so the visible questions match the FAQPage data. The runtime render is now only a fallback. /qr/wifi also gets its own og:description, WebApplication and BreadcrumbList data, and links to the two QR guides.
- **Guides.** There's a new /guides hub, and every "Guides" link points to it. Guides use the tool's colour only (the per-guide colours are removed). Examples are flat receipts, the closing call to action is a real tool tag, and there's a visible breadcrumb with BreadcrumbList data. The holiday example now names Alex. The homepage Guides strip is generated between `<!--HOME-GUIDES-->` markers.
- **/split.** The H1 is now "Split bills and trip costs with friends", and "What are we splitting?" becomes the visible label of the group-name field. The button reads "Seal it and get the link", with a line saying what happens next. Steps are numbered squares, the example is a receipt, questions are the ruled list, and the footer is the full-width band. The title and URL are unchanged.
- **404** offers both tool tags, the "oops" mascot on an open ring, help for group links and popular guides. The footer sits at the bottom.
- **Dark mode shadows** are a dark slab with a faint cream edge instead of beige, on pressable things only, and use the same values in home.css and keyring.css.
- **Performance.** events.ts reads a generated slug list instead of all of guides.json. The two Latin fonts are preloaded. Hashed /assets are cached for a year as immutable, and HSTS is sent on every page.
- **Generated files after merge:** run `npm run guides`, then `npm test`, `npm run typecheck` and `npm run build`. qr/wifi/index.html, the FAQ blocks and the homepage guide strip come from the generator.
- **Not done, on purpose:** naming who runs Keyring or how it's funded (that's for the owner), pre-rendering /privacy, per-guide share cards, the grouped footer and a live preview on /split. They're left for later. The footers still differ slightly between the Split app, /split and the other pages; unifying them is part of the grouped footer work.

## 26 Dec 2026: How Keyring moves (UX round: navigation, feel and motion)

From six journey audits (first visit, the Split group, wayfinding, motion, mobile, feel and copy) and two director memos (product, marketing and behaviour). The identity from the craft pass stays as it is.

**Principles**
- Back undoes the last thing you did and never throws you out. Sheets get a history entry with the same URL and fragment (state `{ sheet: n }` only), so Back closes the top sheet. Chained sheets reuse one entry. Sealing a group replaces the /split entry, so Back from a new group returns to where you came from. The key never leaves the fragment. History state only ever holds `{ sheet, y }`.
- Nothing moves unless you moved it. Background polls, saves and network changes keep focus (stable local `data-k` keys, never logged or sent), typed text and layout. The sync status lives in a reserved slot.
- One job per screen. After sealing, the creator's card says "Send the link to the group" until someone joins. The seal sheet has one primary action, and its ghost button is labelled "I'll share it later". Paying is "Settle up with {name}", and the sheet's button is "I've sent it".
- Never claim more than is true. "Added" appears only when the change is online. Offline changes say they are on this device and will save later. The beforeunload guard runs only while edits are pending. "Anyone with the link can join" replaces "Only people you invite". "Nothing left behind" and "Only people you invite" are banned by tests.
- Recording a payment has Undo (in the toast, for 10s). Toasts sit above the add bar, are never dimmed under a sheet and take no taps except their action (at least 44px). Action toasts pause on hover, focus and hidden pages, and are never replaced by info toasts.
- Concurrent edits are field-level: a new `patchExpense` op that is safe to re-apply and does nothing if the cost is gone. A deleted cost can never be saved back, and an open sheet says who deleted it.
- One site: the same header geometry (72px, same container, the same small-screen link sizes in `home.css` and `shell.css`), the same nav (Split, QR codes, Guides, Privacy) with honest current-page cues (none on the homepage or 404), and one footer list ("How privacy works", Wi-Fi QR codes included). The Split skip control is a button, never a `#` link, so it can't touch the key.

**Motion system**
- Tokens, in both `src/styles/keyring.css` and `src/home/home.css`: `--t-instant` 80ms, `--t-fast` 140ms, `--t-base` 220ms, `--t-surface` 260ms, `--t-slow` 420ms, `--t-moment` 900ms.
- Easings: `--ease-out` cubic-bezier(.2,.8,.2,1), `--ease-in` cubic-bezier(.4,0,1,1), `--ease-inout` cubic-bezier(.65,0,.35,1). `--spring` is kept only for the seal, the Paid stamp, the hero swing and the tag tilt.
- Transform and opacity only. Exits are about 70% of enters. Nothing longer than 260ms sits between a tap and the next possible tap, and no write waits for an animation.
- Sheets slide on phones (240ms in, 180ms out, no overshoot, body never faded) and fade-rise on wider screens; only the backdrop fades. Esc uses the same animated close.
- Hover lift (2px) only on hover-capable fine pointers; keyboard focus gets the same lift.
- Reduced motion: the press sink and colour changes stay. Travel becomes a 120ms fade (`.rm-fade`). There is no spring, scale, rotation or view transition, and the seal is a lock cross-fade. The old blanket `transform: none` is gone because it also removed press feedback.
- Cross-document view transitions are CSS only (`@view-transition { navigation: auto }`), with the header named `site-top`. Smooth scrolling applies only after load (`.ready`), so the first jump to a fragment is instant.

**Site pages**
- **No smooth scroll on arrival.** `html` has no global `scroll-behavior`. Browsers can jump to a #fragment just after the load event, so `.ready` (which turns on smooth scrolling, motion allowed only) is added after load and the visitor's first tap, click or key press. Loading /#faq lands instantly; in-page links glide.
- **Breadcrumbs start where you are.** Guide articles start at "Guides" (no "Keyring" crumb under the logo); the hub has none; /qr/wifi has "QR codes / Wi-Fi QR codes". BreadcrumbList data is unchanged.
- **The Split sticker says it's an example.** "Example", "Priya pays you £45.00" instead of "You're owed £90.00" with two rows, which read like someone's real balance. Guide tags use a name the guides don't use if they mention Priya (today: Dee).
- **A way back to your groups.** If this browser has saved Split groups, the homepage shows "Your group on this device" or "Your groups on this device (n)" under the Split tag, linking to /split. A count only: no names, balances or keys, no new storage and nothing counted.
- **QR behaves like a form.** Enter in Network name moves to Password (or Security when the network is open); the password field's Enter closes the keyboard. A Wi-Fi code waiting for its password says so under the preview, without repeating what was typed. Tabs keep the address in step with `history.replaceState` (/qr, /qr/wifi, /qr?type=text) and update the heading and title; nothing typed goes in the address. Downloads show "Downloaded" on the button for two seconds, announce the file name, and add one next step (test with a phone camera; for Wi-Fi, print it where guests can see). The phone bar never shows while a field has focus or the keyboard is up, and slides out instead of vanishing. The first real code wipes in over the fading example, so the preview is never a blank box. "More:" links are a list of 44px rows.

**Not done, on purpose**
- No new analytics events. `payment_removed` now includes Undo from the "Recorded" toast, so it is logged in DEFINITION_CHANGES with a bumped DEFS_VERSION.
- No pending edits, drafts or balances stored on the device. The add-cost draft is kept in memory only.
- No referrer-based layouts, no auto-share, no confirm dialogs on Back, no count-ups or confetti.
- No group names or balances on the homepage: only a count link, "Your groups on this device (n)".
- The "should a new person share existing costs?" choice is deferred to its own decision.
- Browser checks live in `scripts/ux-gates/*.mjs` (site, split-shell, split-sheets, split-group). They use an existing Playwright install (see each script's header) and are not part of `npm test`, so no new dependency is added.
