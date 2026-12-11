import { describe, expect, it, vi } from 'vitest';

// The tracker needs a browser; only the parsing is tested here.
vi.mock('./track', () => ({ track: () => {} }));

import { arrivalEvents, campaignOf, pageOf, referrerSource, sourceOf, toolLinkEvent } from './source';
import { isEvent, kindOf, PAGES, SOURCE_KINDS, SOURCES, VARIANTS } from './events';

const HOST = 'keyring.site';

describe('tagged links', () => {
  it('reads utm_source, from or ref, and maps aliases', () => {
    expect(sourceOf('?utm_source=email&utm_campaign=qr-launch')).toBe('email');
    expect(sourceOf('?utm_source=Reddit')).toBe('reddit');
    expect(sourceOf('?from=hackernews')).toBe('hn');
    expect(sourceOf('?ref=twitter')).toBe('x');
    expect(sourceOf('?utm_source=newsletter')).toBe('email');
  });

  it('counts unknown tags as "other", and untagged visits as nothing', () => {
    expect(sourceOf('?utm_source=jamies-secret-list')).toBe('other');
    expect(sourceOf('?utm_source=direct')).toBe('other');
    expect(sourceOf('')).toBeNull();
    expect(sourceOf('?utm_medium=email')).toBeNull();
  });
});

describe('referrers', () => {
  it('names search engines, AI assistants and communities from the host only', () => {
    expect(referrerSource('https://www.google.com/', HOST)).toBe('google');
    expect(referrerSource('https://www.google.co.uk/', HOST)).toBe('google');
    expect(referrerSource('android-app://com.google.android.googlequicksearchbox/', HOST)).toBe('google');
    expect(referrerSource('https://gemini.google.com/', HOST)).toBe('gemini');
    expect(referrerSource('https://mail.google.com/', HOST)).toBe('email');
    expect(referrerSource('https://www.bing.com/', HOST)).toBe('bing');
    expect(referrerSource('https://duckduckgo.com/', HOST)).toBe('duckduckgo');
    expect(referrerSource('https://chatgpt.com/', HOST)).toBe('chatgpt');
    expect(referrerSource('https://www.perplexity.ai/', HOST)).toBe('perplexity');
    expect(referrerSource('https://out.reddit.com/abc', HOST)).toBe('reddit');
    expect(referrerSource('https://news.ycombinator.com/item?id=1', HOST)).toBe('hn');
    expect(referrerSource('https://t.co/xyz', HOST)).toBe('x');
  });

  it('treats no referrer as direct, unknown sites as referral, and own pages as not an arrival', () => {
    expect(referrerSource('', HOST)).toBe('direct');
    expect(referrerSource('https://someblog.example/post', HOST)).toBe('referral');
    expect(referrerSource('https://keyring.site/', HOST)).toBeNull();
    expect(referrerSource('http://localhost:8787/', 'localhost')).toBeNull();
    // Look-alikes don't pass as Google.
    expect(referrerSource('https://google.com.evil.example/', HOST)).toBe('referral');
  });
});

describe('arrivals', () => {
  it('maps paths to page ids', () => {
    expect(pageOf('/')).toBe('home');
    expect(pageOf('/qr/wifi/')).toBe('qr-wifi');
    expect(pageOf('/guides/split-holiday-costs')).toBe('split-holiday-costs');
    expect(pageOf('/g/abc')).toBeNull();
    expect(pageOf('/nope')).toBeNull();
  });

  it('counts the source, the landing page, and search landings', () => {
    expect(arrivalEvents('', 'https://www.google.com/', '/qr', HOST)).toEqual(['arrived:google', 'landed:qr', 'arrived_to:search.qr', 'search_landing:qr']);
    expect(arrivalEvents('', 'https://chatgpt.com/', '/split', HOST)).toEqual(['arrived:chatgpt', 'landed:split', 'arrived_to:ai.split', 'search_landing:split']);
    expect(arrivalEvents('?utm_source=email', 'https://www.google.com/', '/qr', HOST)).toEqual(['arrived:email', 'landed:qr', 'arrived_to:email.qr']);
    // Direct stays "direct": never assumed to be a returning visitor.
    expect(arrivalEvents('', '', '/', HOST)).toEqual(['arrived:direct', 'landed:home', 'arrived_to:direct.home']);
    // A page we don't list still counts the arrival, without a landing.
    expect(arrivalEvents('', '', '/404', HOST)).toEqual(['arrived:direct']);
    expect(arrivalEvents('', 'https://keyring.site/', '/split', HOST)).toEqual([]);
  });

  it('only ever produces allowed event names', () => {
    for (const s of SOURCES) expect(isEvent(`arrived:${s}`), s).toBe(true);
    for (const p of Object.keys(PAGES)) {
      expect(isEvent(`landed:${p}`)).toBe(true);
      expect(isEvent(`search_landing:${p}`)).toBe(true);
    }
    expect(isEvent('arrived:jamies-secret-list')).toBe(false);
    expect(kindOf('google')).toBe('search');
    expect(kindOf('claude')).toBe('ai');
  });
});

describe('campaign labels', () => {
  it('counts only allowlisted labels, and never the value itself', () => {
    expect(campaignOf('?utm_campaign=Instagram-Intro')).toBe('instagram-intro');
    expect(campaignOf('?utm_campaign=jamie%40example.com')).toBe('other');
    expect(campaignOf('?utm_campaign=abc123unique')).toBe('other');
    expect(campaignOf('?utm_source=email')).toBeNull();
    const ev = arrivalEvents('?utm_source=instagram&utm_campaign=summer-sale-9f2a', '', '/', HOST);
    expect(ev).toContain('campaign:other');
    expect(ev.join(' ')).not.toContain('summer');
    for (const c of VARIANTS.campaign) expect(isEvent(`campaign:${c}`)).toBe(true);
  });
});

describe('source by landing page', () => {
  it('every kind and page pair is an allowed, bounded name', () => {
    for (const k of Object.keys(SOURCE_KINDS)) for (const p of Object.keys(PAGES)) expect(isEvent(`arrived_to:${k}.${p}`)).toBe(true);
    expect(VARIANTS.arrived_to.length).toBe(Object.keys(SOURCE_KINDS).length * Object.keys(PAGES).length);
    expect(isEvent('arrived_to:search./g/abc')).toBe(false);
  });
});

describe('links to tools, by placement', () => {
  const at = (header = false, footer = false, homeTag = false) => ({ header, footer, homeTag });
  it('names the tool and a fixed placement', () => {
    expect(toolLinkEvent('/split', '/', at(false, false, true), 'home')).toBe('tool_from:split.home-tag');
    expect(toolLinkEvent('/qr', '/', at(true), 'home')).toBe('tool_from:qr.header');
    expect(toolLinkEvent('/qr/wifi', '/guides/x', at(), 'guide')).toBe('tool_from:qr.guide');
    expect(toolLinkEvent('/split/', '/qr', at(false, true), 'page')).toBe('tool_from:split.footer');
    expect(toolLinkEvent('/qr', '/privacy', at(), 'page')).toBe('tool_from:qr.page');
  });
  it('ignores other links and links to the tool you are already in', () => {
    expect(toolLinkEvent('/privacy', '/', at(), 'home')).toBeNull();
    expect(toolLinkEvent('/qr', '/qr', at(true), 'page')).toBeNull();
    expect(toolLinkEvent('/qr', '/qr/wifi', at(true), 'page')).toBeNull();
  });
  it('only produces allowed names', () => {
    for (const t of ['split', 'qr']) for (const p of ['home-tag', 'header', 'footer', 'guide', 'page']) expect(isEvent(`tool_from:${t}.${p}`)).toBe(true);
  });
});
