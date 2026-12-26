/**
 * Hand-drawn stroke icons, 24×24, 2.25px stroke, round caps.
 * They inherit colour from `currentColor`. Static markup only.
 */

const wrap = (paths: string) =>
  `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths}</svg>`;

export const ICONS: Record<string, string> = {
  // Two coins sliding apart
  split: wrap('<circle cx="8" cy="12" r="4.5"/><circle cx="16" cy="12" r="4.5"/><path d="M8 10v4M16 10v4"/>'),
  // A page with a head-and-shoulders and lines
  cv: wrap('<path d="M6 3h9l4 4v14H6z"/><circle cx="10.5" cy="9.5" r="2"/><path d="M8 14c.6-1.4 1.5-2 2.5-2s1.9.6 2.5 2M9 17.5h7"/>'),
  // Folded-corner page with a squiggle
  pdf: wrap('<path d="M6 3h8l5 5v13H6z"/><path d="M14 3v5h5"/><path d="M9 15c1-2 2 2 3 0s2 2 3 0"/>'),
  // A frame with a hill and sun
  image: wrap('<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><circle cx="9" cy="10" r="1.6"/><path d="M4 17l5-4.5 3.5 3 3-2.5 4.5 4"/>'),
  // An eye with a line through it
  eye: wrap('<path d="M2.5 12S6 6 12 6s9.5 6 9.5 6-3.5 6-9.5 6S2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.6"/><path d="M4 20L20 4"/>'),
  // Three finder squares and a few dots
  qr: wrap('<rect x="3.5" y="3.5" width="6" height="6" rx="1"/><rect x="14.5" y="3.5" width="6" height="6" rx="1"/><rect x="3.5" y="14.5" width="6" height="6" rx="1"/><path d="M14.5 14.5h2v2M20.5 14.5v.01M18.5 18.5h2v2M14.5 20.5h.01"/>'),
  // A receipt with a zigzag foot
  invoice: wrap('<path d="M6 3h12v18l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5L6 21z"/><path d="M9 8h6M9 11.5h6M9 15h3"/>'),
  // A wrapped present
  gift: wrap('<rect x="3.5" y="9" width="17" height="11.5" rx="1.5"/><path d="M12 9v11.5M3.5 13h17"/><path d="M12 9c-1.5-3.5-5.5-4-5.5-1.5C6.5 9 12 9 12 9zM12 9c1.5-3.5 5.5-4 5.5-1.5C17.5 9 12 9 12 9z"/>'),
  // A head with a cross: no sign-up
  noAccount: wrap('<circle cx="10" cy="8" r="3.5"/><path d="M3.5 20c.8-3.5 3.4-5.5 6.5-5.5 1.3 0 2.5.3 3.5 1"/><path d="M16 15l5 5M21 15l-5 5"/>'),
  // A padlock: nothing we can read
  lock: wrap('<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/><path d="M12 14.5v2.5"/>'),
  // Footprints fading out: nothing left behind
  trace: wrap('<path d="M7 4.5c1.7 0 2.5 1.6 2.5 3.5S8.6 12 7 12 4.5 10 4.5 8 5.3 4.5 7 4.5zM5 14.5h4"/><path d="M17 9.5c1.7 0 2.5 1.6 2.5 3.5S18.6 17 17 17s-2.5-2-2.5-4 .8-3.5 2.5-3.5z" stroke-dasharray="2 2.6"/><path d="M15 19.5h4" stroke-dasharray="2 2.6"/>'),
  // A phone outline: made on your device
  device: wrap('<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M10.5 18h3"/>'),
  // Angle brackets with a slash: open source
  code: wrap('<path d="M8 7l-5 5 5 5M16 7l5 5-5 5M13.5 4.5l-3 15"/>'),
  // A clock face: deletes after 30 days
  clock: wrap('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
  // A tick
  check: wrap('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
  // A loop: never expires
  infinity: wrap('<path d="M12 12c-2-2.6-3.6-4-5.5-4a4 4 0 0 0 0 8c1.9 0 3.5-1.4 5.5-4zm0 0c2 2.6 3.6 4 5.5 4a4 4 0 0 0 0-8c-1.9 0-3.5 1.4-5.5 4z"/>'),
  arrow: wrap('<path d="M5 12h14M13 6l6 6-6 6"/>'),
  search: wrap('<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/>'),
  plus: wrap('<path d="M12 5v14M5 12h14"/>'),
};
