# SEO plan

From the competitor and SEO research (December 2026; the full report is kept outside the repo). Core finding: "free" and "no sign-up" are table stakes. What competitors can't easily copy is a **checkable** promise: encrypted self-deleting groups, on-device tools, codes with the link inside.

**Rules for copy:** describe how Keyring works and what readers can check. Name a competitor only where its own documentation says the thing we claim. Never publish competitor prices, limits or ratings until checked on the vendor's live pages.

| # | When | Action | Status |
|---|---|---|---|
| 1 | Now | Search Console + Bing; sitemap; group links noindex; check manual actions and the previous owner's URLs and links | Mostly done; old URLs and links still to check in Search Console |
| 2 | Dec | Publish the Split client and crypto source; rewrite /privacy as "how it works, how to check it" | Done: repo public (AGPL-3.0); /privacy explains how to check |
| 3 | Dec | Static, crawlable HTML for /split; homepage says what's live (4 Dec) | Done |
| 3a | Dec | Titles around unclaimed words (encrypted, no account, no tracking, auto-deletes); direct answer at the top of key pages | Done 2 Dec (/, /split, /qr) |
| 4 | Dec | QR content: "Why did my QR code stop working?", "Static vs dynamic", Wi-Fi QR page | Done 2 Dec (/guides/..., /qr/wifi) |
| 5 | Dec–Jan | AlternativeTo and SaaSHub listings; pitch "alternative to" listicles; answer existing threads with disclosure | In progress: AlternativeTo and Product Hunt copy ready (marketing pack) |
| 6 | Dec–Jan | Push the ski guide; add a Tricount alternative page; add "split rent by room size" | To do |
| 7 | Jan–Feb | Next tool: photo privacy + HEIC to JPG, on-device, one launch | To do |
| 8 | Jan, if ready | CV builder: "Download your CV as a PDF free. No card, no account." | To do |
| 9 | Feb–Apr | Split: multi-currency, then itemised bills | Multi-currency done 3 Dec; itemised bills to do |
| 11 | Dec | Indexing push: Search Console Pages report and Request indexing for each sitemap URL; Bing Webmaster Tools (import from Search Console); Cloudflare Crawler Hints (IndexNow) on | To do |
| 10 | Every 2 weeks | Read Search Console queries and Bing AI Performance; build only where there is demand; Secret Santa live by Oct 2027 | Ongoing |

Notes:
- Google's 2026 guidance: AI Overviews and AI Mode use normal ranking; llms.txt and AI-specific rewrites aren't needed. Keep llms.txt (harmless) but don't invest in it.
- Each guide needs its own worked example and edge cases; near-duplicate templated pages risk the scaled-content policy.
- Keyword clusters and target pages: `docs/seo-keywords.md`.

## Ideas

- **Questions into guides (logged 2 Dec 2026).** Add a "Have a question we haven't answered?" link under each FAQ that goes to the Tally form (never a question box on the site: that would mean storing what people type). Turn the best real questions, plus Search Console queries, into FAQ entries or proper guides with worked examples. Internal links between guides help crawling but are not backlinks; trust has to come from other sites.
