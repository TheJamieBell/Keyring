# Keyring

Free everyday tools that don't take your data. **No sign-up. Nothing we can read. Nothing left behind.**

Live at **[keyring.site](https://keyring.site)**:

- **[Keyring Split](https://keyring.site/split)**: split bills and trip costs in a shared group. One link, everyone taps their name, no accounts. End-to-end encrypted; groups delete themselves after 30 days.
- **[Keyring QR](https://keyring.site/qr)**: QR codes for links, Wi-Fi and text that never expire. Made entirely on your device; nothing you type is sent anywhere.

This repository is the whole site: the web app, the Cloudflare Worker that stores encrypted groups, and the tests. It's public so you can check the privacy claims for yourself instead of taking our word for them.

## How Keyring Split keeps your group private

The short version: your phone locks the group before it's saved, and the key lives only in the link you share. Our server stores a locked box it can't open.

**The link.** A group link looks like `https://keyring.site/g/<groupId>#<key>`.

- `groupId` is 16 random bytes (128 bits). It's the box's address on the server.
- `key` is 32 random bytes (256 bits), after the `#`. Browsers never send the part after `#` to a server, so the key never reaches us. Not in requests, not in logs.

**The lock.** In [`src/sync/crypto.ts`](src/sync/crypto.ts), using the browser's built-in Web Crypto:

- Two keys are derived from the link key with HKDF-SHA-256 (salt `keyring/v1/<groupId>`): an AES-GCM-256 key for the data, and a separate **write token**.
- The whole group (names, costs, payments, activity) is turned into JSON, padded to a multiple of 1 KiB so its exact size doesn't leak, and encrypted with AES-GCM using a fresh random 12-byte IV each time. The `groupId` is bound in as additional authenticated data, so a box can't be swapped under another address.

**What the server stores**, in [`worker/src/handler.ts`](worker/src/handler.ts), per group in Cloudflare Workers KV:

- the ciphertext
- a revision number (so two phones saving at once don't overwrite each other)
- the SHA-256 hash of the write token: knowing a group's address isn't enough to change it
- the SHA-256 hash of an **owner token** that only the creator's device holds: only the creator can delete the group
- a 30-day expiry that resets on every save

That's all. No names, no amounts, no IP addresses, no request logs.

**Deleting.** The creator can end a group, which deletes it straight away (Cloudflare's storage can take up to about a minute to drop it everywhere; anything left in that window is still encrypted). Untouched groups expire after 30 days. A phone remembers the groups it has opened (in that browser's local storage) so people can get back to them; "Forget this group" clears that.

**What this does *not* protect against.** Anyone who has the full link can open the group: that's how sharing works. Cloudflare hosts the site, so like any web host it handles the network traffic (it never sees the key or the contents, which are encrypted before they leave your phone). If someone could change the code we serve, they could steal keys; publishing the code is how you can check we haven't. And we can see that *a* group exists and roughly how big it is (to the nearest 1 KiB), but not what's in it.

## How Keyring QR works

Codes are made in your browser with [`qrcode-generator`](https://www.npmjs.com/package/qrcode-generator) and checked by reading them back with [`jsqr`](https://www.npmjs.com/package/jsqr) before download ([`src/qr/`](src/qr)). They're **static**: your link, Wi-Fi details or text go straight into the pattern. There's no redirect through us, so nothing can switch a code off or count its scans. The QR pages load no third-party scripts at all.

## Check it yourself

1. **Split, in your browser's developer tools (Network tab):** open a group, add a cost, and look at the requests to `/api/blob/...`. You'll see `ciphertext` that's meaningless without the key, and the URL never includes the part after `#`.
2. **QR, offline:** open [keyring.site/qr](https://keyring.site/qr) and make any code. Then turn on airplane mode and make another, with a Wi-Fi password if you like. It still works and still downloads, because nothing is sent.
3. **Read the code:** the files linked above, and the tests that pin the behaviour (`npm test`).

## What we count

Plain daily totals of what happens, like "12 costs added" or "a PNG was downloaded", with no group, person, device, page address or IP attached ([`src/analytics/events.ts`](src/analytics/events.ts) is the complete list; the server rejects anything else). Arrivals from other sites are counted by kind of site only ("google", "reddit", from a fixed list in [`src/analytics/source.ts`](src/analytics/source.ts)), never the address. Browsers sending Do Not Track or Global Privacy Control send nothing. Cloudflare Web Analytics (cookie-less) runs on the homepage, the guides and the 404 page only, never on Split or QR pages.

## Running it locally

Needs Node 20 or later.

```bash
npm install
npm test            # unit tests
npm run typecheck
npm run build && npm run worker:dev   # the site as Cloudflare serves it, at http://localhost:8787
```

For editing with hot reload, run `npm run worker:dev` and `npm run dev` in two terminals (site at http://localhost:5173).

| Path | What |
|---|---|
| `src/core/` | Split's data model, money maths (integer pence), balances and fewest-transfer settle-up, quick-add parser |
| `src/sync/` | Encryption and the sync session (offline-tolerant saves, conflict retry) |
| `src/screens/` | Split's screens |
| `src/qr/` | Keyring QR |
| `src/home/`, `index.html` | Homepage and guides |
| `worker/` | The Cloudflare Worker: encrypted storage API, anonymous counts, static site |
| `scripts/` | Builds the guide pages, the guides hub, the sitemap and `llms.txt` from `scripts/guides.json` |

## Security

Found a problem? Please see [SECURITY.md](SECURITY.md).

## Licence

Copyright © 2026 the Keyring authors. Licensed under the [GNU Affero General Public License v3.0 or later](LICENSE): you can use, study, change and share it, and if you run a modified version as a service, you must share your changes under the same licence.

The licence covers the code only. The Keyring name, the key mascot and the logo are not included: if you run your own copy, please give it a different name and look.
