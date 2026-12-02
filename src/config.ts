/** App-wide settings. */

/** The "Help shape Keyring" Tally form. VITE_FEEDBACK_URL overrides it at build time. */
export const FEEDBACK_URL = (import.meta.env.VITE_FEEDBACK_URL as string | undefined) || 'https://tally.so/r/PRO5Jb';

/** Public source code (AGPL-3.0). Linked from the privacy page and every footer. */
export const SOURCE_URL = 'https://github.com/TheJamieBell/Keyring';

export const GROUP_COLOURS = [
  ['sun', 'Sun'],
  ['sky', 'Sky'],
  ['bubblegum', 'Bubblegum'],
  ['tangerine', 'Tangerine'],
  ['pistachio', 'Pistachio'],
  ['lilac', 'Lilac'],
] as const;

export const GROUP_EMOJI = ['🌞', '🏖️', '🍕', '🏠', '🎉', '⛺', '🎿', '🍻', '✈️', '🎂', '💍', '🚐'];

export const MAX_MEMBERS = 30;

export function setGroupColour(colour: string) {
  const ok = GROUP_COLOURS.some(([k]) => k === colour);
  document.documentElement.style.setProperty('--group', `var(--${ok ? colour : 'sun'})`);
}
