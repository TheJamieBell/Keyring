/**
 * Reading Google Search Console data: branded or not, new, gaining, losing, nearly there.
 * Pure functions. The shapes come from the Worker (worker/src/gsc.ts).
 */
import { PAGES } from '../analytics/events';
import type { IndexReport, SearchReport, SearchUnavailable } from '../../worker/src/gsc';

export type { IndexReport, IndexRow, SearchReport, SearchUnavailable, Totals } from '../../worker/src/gsc';
export type Search = SearchReport | SearchUnavailable | null;
export type Index = IndexReport | SearchUnavailable | null;

/** "https://keyring.site/guides/x" → "/guides/x" */
export const shortUrl = (u: string) => u.replace(/^https?:\/\/(www\.)?keyring\.site/, '').replace(/\/$/, '') || '/';

export type Brand = 'branded' | 'non-branded' | 'ambiguous';

/**
 * Conservative on purpose. "keyring" is an everyday word (key rings, GNOME Keyring, keyring QR
 * tags), so a search only counts as branded when it clearly names this site. A search with
 * "keyring" or "key ring" in it but no clear sign it means us is ambiguous.
 */
export function brandOf(query: string): Brand {
  const q = query.toLowerCase();
  if (/keyring\s*\.\s*site|keyringsite|keyring site\b/.test(q)) return 'branded';
  if (/key\s?ring/.test(q)) return 'ambiguous';
  return 'non-branded';
}
export const BRAND_LABELS: Record<Brand, string> = { branded: 'Clearly branded', 'non-branded': 'Clearly non-branded', ambiguous: 'Ambiguous' };

export interface SearchFindings {
  newQueries: SearchReport['queryTotals'];
  gaining: SearchReport['queryTotals'];
  losing: (SearchReport['queryTotals'][number] | (SearchReport['lostQueries'][number] & { impressions: 0 }))[];
  pagesGaining: SearchReport['pages'];
  pagesLosing: SearchReport['pages'];
  pagesWithout: string[];
  noClicks: SearchReport['queryTotals'];
  nearly: SearchReport['queries'];
  brand: Record<Brand, { queries: number; impressions: number; clicks: number }>;
}

/** minImpressions: below this, a query is listed in the tables but not called out as a finding. */
export function findings(s: SearchReport, minImpressions: number): SearchFindings {
  const byImp = <T extends { impressions: number }>(a: T, b: T) => b.impressions - a.impressions;
  const q = s.queryTotals;
  const delta = (x: { impressions: number; prevImpressions: number }) => x.impressions - x.prevImpressions;
  const shown = new Set(s.pages.filter((p) => p.impressions > 0).map((p) => shortUrl(p.page)));
  const brand = { branded: { queries: 0, impressions: 0, clicks: 0 }, 'non-branded': { queries: 0, impressions: 0, clicks: 0 }, ambiguous: { queries: 0, impressions: 0, clicks: 0 } };
  for (const r of q) {
    const b = brand[brandOf(r.query)];
    b.queries++;
    b.impressions += r.impressions;
    b.clicks += r.clicks;
  }
  return {
    newQueries: q.filter((r) => r.prevImpressions === 0 && r.impressions > 0).sort(byImp),
    gaining: q.filter((r) => r.prevImpressions > 0 && delta(r) > 0).sort((a, b) => delta(b) - delta(a)),
    losing: [
      ...q.filter((r) => delta(r) < 0),
      ...s.lostQueries.map((l) => ({ ...l, impressions: 0 as const })),
    ].sort((a, b) => delta(a) - delta(b)),
    pagesGaining: s.pages.filter((p) => delta(p) > 0).sort((a, b) => delta(b) - delta(a)),
    pagesLosing: s.pages.filter((p) => delta(p) < 0).sort((a, b) => delta(a) - delta(b)),
    pagesWithout: Object.values(PAGES).filter((p) => !shown.has(p)),
    noClicks: q.filter((r) => r.impressions > 0 && r.clicks === 0).sort(byImp),
    nearly: s.queries.filter((r) => r.position >= 5 && r.position <= 20 && r.impressions >= minImpressions).sort(byImp),
    brand,
  };
}

/** The notes every Search Console table needs. */
export const SEARCH_NOTES = [
  'Google hides rare searches ("anonymised queries"), so the searches listed add up to less than the totals.',
  'Totals by search alone and by search plus page are counted differently by Google (by property versus by page), so they don\'t have to match each other or the headline totals.',
  'Search Console uses Pacific-time days and runs about two days behind. The most recent days are provisional and usually rise.',
  'Positions are averages over all impressions; a handful of impressions can move them a long way.',
];
