# Keyring stats: how they work

The private dashboard at `/stats` and its downloadable growth report. Everything here is
anonymous daily totals of named actions. This file is public: it describes the system, not the
numbers, targets or plans.

## What is collected

- **Our counts.** The browser sends a batch of event names (from the allowlist in
  `src/analytics/events.ts`) and one number, the version of that list. The Worker keeps
  `(UTC day, event name, count)` rows in one Durable Object for 400 days, plus the first day
  each version of the list was seen. Nothing else: no cookies, identifiers, IP addresses, page
  addresses, referrer addresses, query strings, group ids, URL fragments or typed text. Names
  not on the list are dropped by the server.
- **Server-side counts.** Groups created, opened, ended or missing, save conflicts, groups too
  large and rate limits are counted by the Worker itself, when they succeed or fail.
- **Google Search Console** (read-only, through a service account) and its **URL Inspection**
  for the fixed list of public pages. Fetched when the dashboard asks, cached for 6 hours
  (search) and 24 hours (index status). Never stored, never submits URLs or asks for indexing.
- **Not counted at all:** browsers sending Global Privacy Control or Do Not Track, automated
  browsers, and browsers where "Don't count this device" is on.

## Owner exclusion and its limits

"Don't count this device" on `/stats` sets a flag in that browser's local storage. That browser
then sends no events, and adds `X-Keyring-No-Count: 1` to Split's API calls so the Worker skips
its server-side counts too. Limits:

- It is per browser profile. Other browsers, private windows and cleared storage are counted.
- Other people's phones in the owner's own groups are counted (their group opens, saves).
- It can't be checked from the server: the dashboard just reports whether the browser viewing
  it is excluded.

## Events (version 2 additions)

| Event | Counts | When |
| --- | --- | --- |
| `arrived_to:<kind>.<page>` | Outside visit by kind of source and first page | Same moment as `arrived` |
| `campaign:<label>` | Outside visit with an allowlisted `utm_campaign`; otherwise `campaign:other` | Arrival |
| `tool_from:<tool>.<placement>` | Click on a link to a live tool: `home-tag`, `header`, `footer`, `guide`, `page` | Click (links to the tool you're in don't count) |
| `feedback_click` | Feedback form link clicked (it existed but was never sent before) | Click |
| `next_seen` | "Coming next" list at least half on screen | Once per page load |
| `create_start` | First typing in Split's create form | Once per page load |
| `create_problem:<reason>` | `no-name`, `no-you`, `no-others` (form prompts) or `network` (save failed). `create_error` stays as the running total | When shown |
| `link_problem:<reason>` | `no-key`, `wrong-key` (couldn't decrypt), `offline`. Gone groups stay `group_missing` (server) | When shown |
| `invite_share_done` | Phone's share sheet reported a share (not proof it was sent) | Share promise resolved |
| `qr_mode:<type>` | Switched QR type | Click |
| `qr_made:<type>` | A code made from typed content, settled for 1.5 s | Once per type per page load |
| `qr_checked:ok/fail/pending` | Scan-check state of each exported code | With each download or copy |
| `qr_export_fail:png/svg/copy` | Export failed | On failure |

Definition changes in version 2: `invite_copied` now counts only after the clipboard write
succeeded; `invite_shared` is relabelled "Share sheet opened" (unchanged behaviour);
`join_picked` counts only once the name was found and claimed.

To add events: add them to `events.ts`, list them in `ADDED_IN` under a new version, bump
`DEFS_VERSION`, and add any change of meaning to `DEFINITION_CHANGES`. The dashboard then shows
them as "not measured" until the first day that version arrives, instead of as zeros.

## Adding a tool's analytics

Add one entry to `src/analytics/products.ts`: id, name, page, view events, the primary
meaningful action, secondary actions, error events, and demo events (prefix `demo_`, always
reported separately). Examples for planned tools, not built:

- Decide: primary `decide_done` (a decision completed).
- PDF tools: primary `pdf_export:<tool>` after the file is saved.
- Image converter: primary `image_export:<format>` after the file is saved.
- Invoice maker: primary `invoice_export:pdf` after the file is saved.
- Contact cards: primary `vcard_export` after the file is saved.

## Periods

All our days are UTC. "Last N days" means the N most recent complete days ending yesterday,
compared with the N before. Today is partial and labelled as such. "Last 24 hours" is not
available: hourly counts were considered and left out, because at current volumes an hourly
count could reveal when one person used the site. Search Console uses Pacific-time days and
runs about two days behind.

## Private settings: targets, dated notes, thresholds

The Worker secret `STATS_CONFIG` (Cloudflare, keyring-sync, Settings, Variables and Secrets)
holds JSON like the example below. It is returned only with the stats password, and can be
edited without a deploy. Invalid entries are dropped and listed as warnings on the dashboard.

Metrics: `outside_visits`, `gsc_impressions`, `gsc_clicks`, `split_groups`, `qr_exports`,
`group_joins`, `costs_added`, `page_views`. Note kinds: `launch`, `campaign`, `change`, `seo`,
`guide`, `other`.

Illustrative example (made-up numbers; the real targets live only in the secret):

```json
{
  "targets": [
    { "metric": "outside_visits", "label": "January: outside visits", "target": 1000, "from": "2027-01-01", "to": "2027-01-31", "baseline": 400, "baselineDate": "2026-12-31" },
    { "metric": "split_groups",   "label": "January: Split groups",   "target": 50,   "from": "2027-01-01", "to": "2027-01-31" }
  ],
  "annotations": [
    { "date": "2026-12-07", "kind": "change", "text": "Site redesign: tools first, shared header and footer" }
  ],
  "thresholds": { "minEvents": 20, "minChange": 10, "minImpressions": 30 }
}
```

Optional per target: `baseline` (a number) and `baselineDate`.

## Search Console clicks vs our Google visits

They are not expected to match, and the dashboard doesn't force them to. Ours is a floor:
GPC/DNT browsers (default in Brave, DuckDuckGo's browser and Firefox private windows), content
blockers, the owner's excluded browsers and visitors who leave before the script sends are not
counted, and apps that drop the referrer arrive as "direct or unknown". Google counts each
click from its results, on Pacific-time days, with recent days provisional. The dashboard
compares them on settled days only and lists these reasons.
