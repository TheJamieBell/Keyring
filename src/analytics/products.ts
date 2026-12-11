/**
 * What the stats page reports for each live tool. Adding a tool's analytics = one entry here
 * (plus its events in events.ts); the dashboard and report pick it up without other changes.
 *
 * views:     events that mean the tool's page was shown
 * primary:   the one meaningful action ("did they get what they came for?")
 * secondary: other actions worth seeing next to it
 * errors:    things going wrong, by fixed category
 * demo:      example or demo-mode events. Always reported separately and never added to real
 *            usage. Name them with a demo_ prefix. None exist yet.
 *
 * Planned tools (examples only, not built): Decide → completed decisions; PDF tools → files
 * exported; Image converter → images exported; Invoice maker → invoices exported; Contact
 * cards → cards exported. See docs/stats.md.
 */
import { VARIANTS } from './events';

export interface Action {
  label: string;
  events: string[];
  /** One line on what exactly is counted, for the report's definitions. */
  note?: string;
}

export interface ProductAnalytics {
  id: string;
  name: string;
  page: string;
  views: string[];
  primary: Action;
  secondary: Action[];
  errors: Action[];
  demo: string[];
}

const all = <K extends keyof typeof VARIANTS>(k: K) => (VARIANTS[k] as readonly string[]).map((v) => `${k}:${v}`);

export const PRODUCTS: ProductAnalytics[] = [
  {
    id: 'split',
    name: 'Split',
    page: '/split',
    views: ['split_create_view'],
    primary: { label: 'Groups created', events: ['group_created'], note: 'Counted by the server when a new group is saved, so it only counts real successes.' },
    secondary: [
      { label: 'Started filling in a new group', events: ['create_start'], note: 'First typing in the create form, once per page load.' },
      { label: 'Group link opens', events: ['group_opened'], note: 'Server: a group loaded from a link (any phone). Polling is not counted.' },
      { label: 'Join screen views', events: ['join_view'] },
      { label: 'Join events', events: ['join_picked', 'join_added_self'], note: 'Picked a name, or added themselves, on a phone that did not know them.' },
      { label: 'Costs added', events: ['cost_added_quick', 'cost_added_form'], note: 'After the cost is applied to the group on that phone. Server save problems are counted separately.' },
      { label: 'Costs edited or removed', events: ['cost_edited', 'cost_deleted'] },
      { label: 'Repayments list opened', events: ['payments_opened'] },
      { label: 'Payments recorded', events: ['payment_recorded'] },
      { label: 'Groups reaching all square', events: ['all_square'], note: 'A recorded payment left nothing owed.' },
      { label: 'Came back to a group on the same phone', events: ['return_visit'], note: 'Uses what that phone already stores for the group. No identifier is sent.' },
    ],
    errors: [
      { label: 'Group not created, by reason', events: all('create_problem') },
      { label: 'Save errors shown', events: ['save_error'] },
      { label: 'Two phones saved at once (retried)', events: ['save_conflict'] },
      { label: 'Group too big to save', events: ['save_too_large'] },
      { label: 'Went offline in a group', events: ['offline_seen'] },
      { label: 'Group link could not be opened', events: all('link_problem') },
      { label: 'Old or ended group links opened', events: ['group_missing'] },
      { label: 'Rate limited', events: ['rate_limited'] },
    ],
    demo: [],
  },
  {
    id: 'qr',
    name: 'QR codes',
    page: '/qr',
    views: ['qr_view'],
    primary: { label: 'Codes downloaded or copied', events: ['qr_download:png', 'qr_download:svg', 'qr_copy'], note: 'After the file was saved or the image copied.' },
    secondary: [
      { label: 'Page loads that made a code', events: all('qr_made'), note: 'At most once per type per page load, after typing stopped for 1.5 seconds. Not every keystroke or redraw.' },
      { label: 'QR type chosen', events: all('qr_mode') },
      { label: 'PNG downloads', events: ['qr_download:png'] },
      { label: 'SVG downloads', events: ['qr_download:svg'] },
      { label: 'Images copied', events: ['qr_copy'] },
      { label: 'Exported codes that passed the scan check', events: ['qr_checked:ok'] },
    ],
    errors: [
      { label: 'Exported codes that failed the scan check', events: ['qr_checked:fail'] },
      { label: 'Scan check failed while editing', events: ['qr_scan_fail'], note: 'Once per different code that failed, including half-typed ones. Noisy; the export check above is cleaner.' },
      { label: 'Export failed', events: all('qr_export_fail') },
    ],
    demo: [],
  },
];
