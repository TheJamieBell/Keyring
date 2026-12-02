/**
 * The Keyring tool registry. Adding a tool to the homepage = adding one entry here.
 *
 * icon:   a key of ICONS in src/home/icons.ts
 * colour: a card colour token from src/home/home.css (brass, coral, sky, mint, lilac, pink)
 * href:   live tools only
 * newUntil: for a freshly launched tool, the date (YYYY-MM-DD) its "New" badge and homepage
 *           announcement stop showing. Set it about two months after launch.
 */

export type ToolStatus = 'live' | 'coming-soon';
export type ToolCategory = 'Documents' | 'Photos' | 'Money' | 'Groups' | 'Utilities';
export type CardColour = 'brass' | 'coral' | 'sky' | 'mint' | 'lilac' | 'pink';

export interface Tool {
  id: string;
  name: string;
  category: ToolCategory;
  status: ToolStatus;
  description: string;
  /** Finishes the sentence "Instead of…". */
  insteadOf: string;
  icon: string;
  colour: CardColour;
  href?: string;
  /** Show as new until this date (YYYY-MM-DD, inclusive). Live tools only. */
  newUntil?: string;
  /** Extra words people might search for. */
  keywords: string[];
}

export const CATEGORIES: ToolCategory[] = ['Documents', 'Photos', 'Money', 'Groups', 'Utilities'];

/** Where "Suggest a tool" goes: the Tally form "Help shape Keyring". */
export const SUGGEST_URL = 'https://tally.so/r/PRO5Jb';
/** Where the footer "Feedback" link goes (same form). */
export const FEEDBACK_URL = 'https://tally.so/r/PRO5Jb';

export const TOOLS: Tool[] = [
  {
    id: 'split',
    name: 'Split',
    category: 'Money',
    status: 'live',
    description: 'Share costs with friends, flatmates or a whole trip. One link, everyone taps their name.',
    insteadOf: 'expense apps that make everyone sign up.',
    icon: 'split',
    colour: 'brass',
    href: '/split',
    keywords: ['expenses', 'bills', 'splitwise', 'trip', 'holiday', 'flatmates', 'rent', 'owe', 'iou', 'group'],
  },
  {
    id: 'cv',
    name: 'CV builder',
    category: 'Documents',
    status: 'coming-soon',
    description: 'Build a proper CV and download it free. No paywall at the last step.',
    insteadOf: 'CV sites that charge you at the download button.',
    icon: 'cv',
    colour: 'sky',
    keywords: ['resume', 'résumé', 'job', 'cover letter', 'template', 'pdf'],
  },
  {
    id: 'pdf',
    name: 'PDF tools',
    category: 'Documents',
    status: 'coming-soon',
    description: 'Merge, compress, sign and redact PDFs. Your file never uploads anywhere.',
    insteadOf: 'sites that upload your payslips and contracts to their servers.',
    icon: 'pdf',
    colour: 'coral',
    keywords: ['merge', 'combine', 'join', 'compress', 'shrink', 'sign', 'signature', 'redact', 'split pdf', 'rotate'],
  },
  {
    id: 'image',
    name: 'Image converter',
    category: 'Photos',
    status: 'coming-soon',
    description: 'Turn iPhone photos into JPGs, shrink them and resize them, right on your device.',
    insteadOf: 'converters that upload your photos to do it.',
    icon: 'image',
    colour: 'mint',
    keywords: ['heic', 'jpg', 'jpeg', 'png', 'webp', 'convert', 'resize', 'compress', 'shrink', 'iphone'],
  },
  {
    id: 'photo-privacy',
    name: 'Photo privacy',
    category: 'Photos',
    status: 'coming-soon',
    description: 'Strip hidden location data and blur faces or number plates before you post.',
    insteadOf: 'posting photos that quietly reveal where you live.',
    icon: 'eye',
    colour: 'lilac',
    keywords: ['exif', 'metadata', 'location', 'gps', 'blur', 'face', 'number plate', 'license plate', 'remove'],
  },
  {
    id: 'qr',
    name: 'QR codes',
    category: 'Utilities',
    status: 'live',
    description: "Make a QR code that's free and never expires. Links, Wi-Fi and text, made on your device.",
    insteadOf: 'QR sites that switch your code off unless you pay.',
    icon: 'qr',
    colour: 'pink',
    href: '/qr',
    newUntil: '2027-01-31',
    keywords: ['qr', 'code', 'barcode', 'link', 'wifi', 'menu', 'generator'],
  },
  {
    id: 'invoice',
    name: 'Invoice maker',
    category: 'Money',
    status: 'coming-soon',
    description: 'Make a clean invoice in a minute. Nothing stored on our side.',
    insteadOf: 'invoicing apps that want an account first.',
    icon: 'invoice',
    colour: 'mint',
    keywords: ['invoice', 'bill', 'receipt', 'freelance', 'quote', 'estimate', 'self-employed'],
  },
  {
    id: 'secret-santa',
    name: 'Secret Santa',
    category: 'Groups',
    status: 'coming-soon',
    description: 'Draw names fairly. Everyone opens the link and sees only their own match.',
    insteadOf: "gift draw sites that collect everyone's email.",
    icon: 'gift',
    colour: 'coral',
    keywords: ['christmas', 'gift', 'draw', 'names', 'random', 'kris kringle', 'office', 'family'],
  },
];

/** Does a tool match the search text? Every word typed must appear somewhere. */
/** A live tool still inside its "New" window. */
export function isNew(tool: Tool, today: Date = new Date()): boolean {
  if (tool.status !== 'live' || !tool.newUntil) return false;
  return today.toISOString().slice(0, 10) <= tool.newUntil;
}

/** Display order: new tools first, then other live tools, then coming soon. Otherwise registry order. */
export function sortTools(tools: Tool[], today: Date = new Date()): Tool[] {
  const rank = (t: Tool) => (isNew(t, today) ? 0 : t.status === 'live' ? 1 : 2);
  return tools.map((t, i) => ({ t, i })).sort((a, b) => rank(a.t) - rank(b.t) || a.i - b.i).map((x) => x.t);
}

export function matchesSearch(tool: Tool, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = [tool.name, tool.description, tool.category, tool.insteadOf, ...tool.keywords].join(' ').toLowerCase();
  return words.every((w) => hay.includes(w));
}
