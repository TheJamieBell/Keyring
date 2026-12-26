import { describe, expect, it } from 'vitest';
// Read as text by Vite, so this test type-checks with the browser code (no Node types needed).
import html from '../../qr/index.html?raw';
import wifiHtml from '../../qr/wifi/index.html?raw';
import { KIND_PAGE, kindFromAddress } from './pages';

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

describe('QR tabs in the address', () => {
  it('opens Wi-Fi on /qr/wifi and text on ?type=text, and the default otherwise', () => {
    expect(kindFromAddress('/qr/wifi', '')).toBe('wifi');
    expect(kindFromAddress('/qr', '?type=text')).toBe('text');
    expect(kindFromAddress('/qr', '')).toBeNull();
    expect(kindFromAddress('/qr', '?type=something')).toBeNull();
  });

  it('uses fixed paths only', () => {
    expect(Object.values(KIND_PAGE).map((p) => p.path)).toEqual(['/qr', '/qr/wifi', '/qr?type=text']);
  });

  it("uses each page's own heading and title for Link and Wi-Fi", () => {
    expect(html).toContain(`<title>${KIND_PAGE.link.title}</title>`);
    expect(html).toContain(`<h1>${KIND_PAGE.link.h1}</h1>`);
    expect(wifiHtml).toContain(`<title>${KIND_PAGE.wifi.title}</title>`);
    expect(wifiHtml).toContain(`<h1>${KIND_PAGE.wifi.h1}</h1>`);
    expect(KIND_PAGE.text).toEqual({ path: '/qr?type=text', h1: 'Make a text QR code', title: 'Free Text QR Code Generator, No Sign-Up · Keyring' });
  });
});

describe('QR form and feedback markup', () => {
  it('moves on with Enter in the Wi-Fi form', () => {
    expect(html).toMatch(/id="wifi-ssid"[^>]*enterkeyhint="next"|enterkeyhint="next"[^>]*id="wifi-ssid"/);
    expect(html).toMatch(/id="wifi-pass"[^>]*enterkeyhint="done"/);
  });

  it('has polite live regions for the missing password and downloads', () => {
    expect(html).toContain('<p class="hint need-pass" id="wifi-need-pass" aria-live="polite"></p>');
    expect(html).toContain('<p class="sr-only" id="dl-status" aria-live="polite"></p>');
  });

  it('lists more guides as block links, not an inline "More:" line', () => {
    expect(html).not.toContain('<p>More:');
    expect(html).toMatch(/<nav class="qr__more"[\s\S]*?<ul>[\s\S]*?<li><a href="\/qr\/wifi">Wi-Fi QR codes<\/a><\/li>/);
  });

  it('marks QR codes as the current page and has a Guides link', () => {
    const nav = /<nav class="nav" aria-label="Main">([\s\S]*?)<\/nav>/.exec(html)?.[1] ?? '';
    expect(nav).toContain('<a href="/guides">Guides</a>');
    expect(nav.match(/aria-current/g)?.length).toBe(1);
    expect(nav).toMatch(/href="\/qr"[^>]*aria-current="page"/);
  });
});
