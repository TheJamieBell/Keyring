// Runs in Node (vitest), so it's excluded from the browser type-check in tsconfig.json.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The Split page also serves group links, which carry their key after the #.
// Nothing that reports page addresses to a third party may ever load there.
describe('privacy guard', () => {
  it.each(['split/index.html', 'privacy/index.html', 'qr/index.html', 'qr/wifi/index.html'])('%s loads no third-party scripts', (file) => {
    const html = readFileSync(file, 'utf8');
    expect(html).not.toMatch(/cloudflareinsights|<script[^>]+src=["']https?:/i);
  });
});
