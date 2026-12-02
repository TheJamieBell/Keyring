# SEO and AI-search keywords

Starting list, drafted from what people typically search. **Search volumes are not verified.** After 2–3 weeks, replace guesses with real data from Google Search Console → Performance (queries, impressions, clicks) and Bing Webmaster Tools.

Each cluster has one page that answers it. Pages are generated from `scripts/guides.json` (run `npm run guides`, or it runs on every build).

| Cluster | Example searches | Intent | Page | Status |
|---|---|---|---|---|
| Split costs, no app / no sign-up | split bills without app, split expenses no sign up, bill splitter no account, split costs with a link | Do it now | `/split` (FAQ + how it works) | Live |
| Holidays | how to split holiday costs with friends, split villa cost, group holiday money, who owes who holiday | Learn, then do | `/guides/split-holiday-costs` | Live |
| House shares | split bills with housemates, house share bills app, split utilities flatmates, council tax split housemates | Learn, then do | `/guides/split-bills-with-housemates` | Live |
| Stag and hen dos | how to split stag do costs, hen do cost split, groom doesn't pay stag do, stag do spreadsheet | Learn, then do | `/guides/split-stag-and-hen-do-costs` | Live |
| Ski trips | split ski trip costs, chalet cost split, ski trip expenses group | Learn, then do | `/guides/split-ski-trip-costs` | Live |
| Alternatives | splitwise alternative, splitwise alternative no sign up, splitwise free alternative, tricount alternative | Compare | `/guides/splitwise-alternative-no-sign-up` | Live |
| Privacy angle | private expense splitter, encrypted bill splitting, expense app no data | Compare | `/privacy`, homepage | Live (thin) |
| Next guides | split a restaurant bill, festival costs split, wedding party costs, society trip costs, uni trip costs, Christmas dinner cost split, Airbnb split, road trip fuel split | Learn, then do | not built | Ideas |

## For AI search (Google AI Mode / Overviews, ChatGPT, Perplexity)

- They can only use pages a search engine has indexed: keep Search Console and Bing Webmaster Tools healthy.
- They quote pages that answer a question directly. Each guide leads with the answer, has numbered steps, a worked example with real numbers, and FAQ markup.
- `public/llms.txt` summarises Keyring for AI assistants.
- Links from real discussions (Hacker News, Reddit, forums) matter more than anything on the page.

## After launch, every two weeks

1. Search Console → Performance → Queries: note queries with impressions but few clicks. Improve that page's title and first paragraph.
2. Queries with no matching page: add a guide (one entry in `scripts/guides.json`).
3. Check Pages → "Not indexed" reasons.
