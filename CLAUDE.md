# Keyring: notes for Claude Code

- The product plan (pricing, roadmap) is kept privately, outside this public repository. Ask the owner if you need it. `docs/seo-plan.md` and `docs/decisions.md` are public.
- The style guide (`styleguide.html`) was signed off on 2026-11-24. Decisions are in `docs/decisions.md`; record new ones there.
- Group data reaching the DOM goes through `h()` in `src/ui/dom.ts` (text nodes only). Never put group data in `innerHTML`.
- Edits go through `GroupSession.update(op)`. New kinds of change need a new `Op` that is safe to re-apply on a newer version.
- Worker entry `worker/src/index.ts` may only export the fetch handler and the `Stats` Durable Object class; logic lives in `handler.ts`.
- Analytics: only names from `src/analytics/events.ts`, sent with `track()`. Never send ids, names, amounts, URLs or anything from inside a group. Never add third-party scripts to `split/index.html` (a test enforces it).
- Run `npm run typecheck`, not just the tests: the tests do not type-check.
- Money is always integer pence. Every split must add back to the exact total; keep the tests proving it.
- For groups, the server must only ever see ciphertext, the rev number and token hashes (plus the allowlisted, anonymous event counts above). Never log request bodies.
- Never add cookies, accounts, emails, third-party scripts or third-party font requests to the live site. The one exception is Cloudflare's cookie-less Web Analytics beacon on the homepage, 404 and guides (see `docs/decisions.md`); never add it anywhere else. Fonts are self-hosted via `@fontsource-variable`.
- Homepage tools come from the registry in `src/tools.ts`; add tools there, not in HTML.
- Guides: edit `scripts/guides.json` (and `src/content/split-faq.json` for the Split FAQ); never edit the generated files in `guides/`.
- Never write a literal closing head tag inside an HTML comment: Vite injects its asset tags before the first one.
- Split uses the tokens and components in `src/styles/keyring.css`; the homepage uses `src/home/home.css`. Owe/owed always carries words, not just colour. Tap targets at least 44px.
- Run `npm test` and `npm run typecheck` before committing.
