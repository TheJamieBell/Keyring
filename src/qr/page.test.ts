import { describe, expect, it } from 'vitest';
// Read as text by Vite, so this test type-checks with the browser code (no Node types needed).
import html from '../../qr/index.html?raw';

describe('qr/index.html', () => {
  it('never claims "no tracking", head included', () => {
    expect(html).not.toMatch(/no tracking/i);
  });

  it('has the agreed title', () => {
    expect(html).toContain('<title>Free QR Code Generator: Never Expires, No Sign-Up · Keyring</title>');
  });

  it('has the pre-rendered FAQ markers inside #qr-faq', () => {
    expect(html).toMatch(/<div class="faq" id="qr-faq"><!--QR-FAQ-->[\s\S]*?<!--\/QR-FAQ--><\/div>/);
  });

  it('keeps everything the guide builder replaces', () => {
    for (const marker of [
      '<!--QR-INTRO-->',
      '<!--/QR-INTRO-->',
      '<!--QR-ABOUT-->',
      '<!--/QR-ABOUT-->',
      '<!--FAQ-LD-->',
      '<!--/FAQ-LD-->',
      '<body data-page="qr">',
      '<link rel="canonical" href="https://keyring.site/qr">',
      '<meta property="og:url" content="https://keyring.site/qr">',
      '<!-- No analytics scripts on this page',
    ]) {
      expect(html).toContain(marker);
    }
    expect(html).toMatch(/<script type="application\/ld\+json">\{"@context":"https:\/\/schema.org","@type":"WebApplication",[^\n]*<\/script>/);
  });

  it('loads no third-party scripts', () => {
    const srcs = [...html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map((m) => m[1]!);
    expect(srcs.length).toBeGreaterThan(0);
    for (const src of srcs) expect(src).toMatch(/^\/(?!\/)/);
  });
});
