/**
 * Every event Keyring can count, and nothing else.
 *
 * Counts are plain daily totals ("3 costs added on 2 Dec"). No group, person,
 * device or IP address is ever attached. The server rejects any name not on
 * this list, so no free text can sneak in. Searches are counted (found / not
 * found) but what people typed is never sent.
 */
import { CATEGORIES, TOOLS } from '../tools';
import GUIDES from '../../scripts/guides.json';

/** Fixed events, with the label shown on the stats page. */
export const EVENTS = {
  // Server side (counted by the Worker itself)
  group_created: 'Groups created',
  group_opened: 'Group opened (any phone)',
  group_saved: 'Group changes saved',
  group_ended: 'Groups ended by their owner',
  group_missing: 'Old or ended group links opened',
  save_conflict: 'Two phones saved at once (retried)',
  save_too_large: 'Group too big to save',
  rate_limited: 'Rate limited',

  // Homepage
  home_view: 'Homepage views',
  home_search_miss: 'Searches with no result',
  suggest_click: '"Suggest a tool" clicks',
  feedback_click: '"Feedback" clicks',

  // Split: creating
  split_create_view: 'Create screen views',
  create_error: 'Tried to seal with something missing',
  invite_opened: 'Invite sheet opened',
  invite_shared: 'Link shared (share sheet)',
  invite_copied: 'Link copied',

  // Split: joining
  join_view: 'Join screen views',
  join_picked: 'Picked their name',
  join_added_self: 'Added themselves ("not on the list")',
  join_taken_prompt: 'Picked a name already taken',

  // Split: using a group
  group_view: 'Group screen views',
  return_visit: 'Came back to a group on the same phone',
  cost_added_quick: 'Costs added with quick add',
  cost_added_form: 'Costs added with the form',
  cost_edited: 'Costs edited',
  cost_deleted: 'Costs deleted',
  cost_undo: 'Deletes undone',
  payment_recorded: 'Payments recorded',
  payment_partial: '…of which part payments',
  payment_by_other: '…recorded by someone not in it',
  payment_removed: 'Payments removed',
  all_square: 'Groups reaching all square',
  remind_opened: 'Remind opened',
  remind_sent: 'Reminders sent or copied',
  breakdown_opened: '"How we got this" opened',
  cost_page_opened: 'Cost pages opened',
  all_costs_opened: '"See all costs" opened',
  activity_opened: '"See all activity" opened',
  payments_opened: 'Payments list opened',
  wrapup_opened: 'Wrap-up opened',
  wrapup_copied: 'Wrap-up copied',
  person_added: 'People added from the menu',
  switch_person: 'Switched person',
  forget_group: 'Forgot a group on a phone',
  offline_seen: 'Went offline in a group',
  save_error: 'Save errors shown',

  // QR codes (what's in a code is never sent; only that one was made)
  qr_view: 'QR page views',
  qr_scan_fail: 'QR scan check failed',
  qr_copy: 'QR image copied',
} as const;

/**
 * Where a visit came from. Set from a tagged link (?utm_source=…) or, failing that,
 * from the kind of site the visitor clicked through from. Only these names are ever
 * sent: never the referring address itself. See source.ts.
 */
export const SOURCE_KINDS = {
  search: ['google', 'bing', 'duckduckgo', 'ecosia', 'yahoo', 'brave', 'search-other'],
  ai: ['chatgpt', 'perplexity', 'claude', 'gemini', 'copilot'],
  community: ['reddit', 'hn', 'producthunt', 'indiehackers', 'devto', 'github', 'alternativeto', 'saashub'],
  social: ['x', 'linkedin', 'facebook', 'instagram', 'whatsapp'],
  email: ['email'],
  print: ['qr'],
  direct: ['direct'],
  other: ['referral', 'other'],
} as const;
export type SourceKind = keyof typeof SOURCE_KINDS;
export const SOURCES = Object.values(SOURCE_KINDS).flat() as readonly string[];
export const kindOf = (source: string): SourceKind =>
  (Object.entries(SOURCE_KINDS).find(([, v]) => (v as readonly string[]).includes(source))?.[0] as SourceKind) ?? 'other';

/** Pages a visit can land on, by id. Guides use their slug. */
export const PAGES: Record<string, string> = {
  home: '/',
  split: '/split',
  qr: '/qr',
  'qr-wifi': '/qr/wifi',
  privacy: '/privacy',
  ...Object.fromEntries(GUIDES.map((g) => [g.slug, `/guides/${g.slug}`])),
};

/** Events with a small fixed set of variants. */
export const VARIANTS = {
  tool_open: TOOLS.filter((t) => t.status === 'live').map((t) => t.id),
  tool_want: TOOLS.filter((t) => t.status === 'coming-soon').map((t) => t.id),
  filter: CATEGORIES.map((c) => c.toLowerCase()),
  group_size: ['2-3', '4-6', '7-10', '11-15', '16+'],
  open_age: ['today', '1-7d', '8-30d'],
  guide_view: GUIDES.map((g) => g.slug),
  qr_download: ['png', 'svg'],
  qr_kind: ['link', 'wifi', 'text'],
  arrived: SOURCES,
  landed: Object.keys(PAGES),
  search_landing: Object.keys(PAGES),
} as const;

export const VARIANT_LABELS: Record<keyof typeof VARIANTS, string> = {
  tool_open: 'Tool opened from the homepage',
  tool_want: '"I want this" on a coming-soon tool',
  filter: 'Homepage category filter used',
  group_size: 'People in a group when created',
  open_age: 'Age of the group when opened',
  guide_view: 'Guide page views',
  qr_download: 'QR codes downloaded',
  qr_kind: 'Kind of QR code downloaded',
  arrived: 'Visits from outside, by where they came from',
  landed: 'Visits from outside, by first page',
  search_landing: 'Visits from search or AI, by first page',
};

export type FixedEvent = keyof typeof EVENTS;
export type VariantEvent = { [K in keyof typeof VARIANTS]: `${K}:${(typeof VARIANTS)[K][number]}` }[keyof typeof VARIANTS];
export type EventName = FixedEvent | VariantEvent;

const ALLOWED = new Set<string>([
  ...Object.keys(EVENTS),
  ...Object.entries(VARIANTS).flatMap(([k, vs]) => (vs as readonly string[]).map((v) => `${k}:${v}`)),
]);

export const isEvent = (name: unknown): name is EventName => typeof name === 'string' && ALLOWED.has(name);

export function groupSizeBucket(n: number): VariantEvent {
  return `group_size:${n <= 3 ? '2-3' : n <= 6 ? '4-6' : n <= 10 ? '7-10' : n <= 15 ? '11-15' : '16+'}`;
}

export function openAgeBucket(createdAt: number, now = Date.now()): VariantEvent {
  const days = (now - createdAt) / 86_400_000;
  return `open_age:${days < 1 ? 'today' : days <= 7 ? '1-7d' : '8-30d'}`;
}

/** Most events a single request may carry. */
export const MAX_BATCH = 30;
