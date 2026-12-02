/** The Keyring key. Fixed SVG, no user data, so innerHTML is safe here. */

export type Pose = 'hello' | 'wink' | 'sealed' | 'oops';

const faces: Record<Pose, string> = {
  hello:
    '<circle cx="47" cy="50" r="5.5" fill="var(--on-colour)"/><circle cx="73" cy="50" r="5.5" fill="var(--on-colour)"/><path d="M45 66 Q60 80 75 64" fill="none" stroke="var(--on-colour)" stroke-width="5" stroke-linecap="round"/><path d="M66 38 l12 -4" stroke="var(--on-colour)" stroke-width="4" stroke-linecap="round"/>',
  wink:
    '<path d="M40 51 q7 -7 14 0" fill="none" stroke="var(--on-colour)" stroke-width="5" stroke-linecap="round"/><circle cx="73" cy="50" r="5.5" fill="var(--on-colour)"/><path d="M44 64 Q60 82 77 63" fill="var(--on-colour)" stroke="var(--on-colour)" stroke-width="4" stroke-linejoin="round"/><path d="M56 71 q6 7 12 1" fill="var(--owe)"/>',
  sealed:
    '<path d="M40 52 q7 6 14 0" fill="none" stroke="var(--on-colour)" stroke-width="5" stroke-linecap="round"/><path d="M66 52 q7 6 14 0" fill="none" stroke="var(--on-colour)" stroke-width="5" stroke-linecap="round"/><path d="M50 67 Q60 74 70 67" fill="none" stroke="var(--on-colour)" stroke-width="5" stroke-linecap="round"/>',
  oops:
    '<circle cx="47" cy="50" r="7" fill="var(--card)" stroke="var(--on-colour)" stroke-width="4"/><circle cx="73" cy="50" r="7" fill="var(--card)" stroke="var(--on-colour)" stroke-width="4"/><circle cx="48" cy="51" r="2.5" fill="var(--on-colour)"/><circle cx="74" cy="51" r="2.5" fill="var(--on-colour)"/><path d="M48 72 q4 -5 8 0 t8 0 t8 0" fill="none" stroke="var(--on-colour)" stroke-width="4" stroke-linecap="round"/>',
};

export function mascotSvg(pose: Pose): string {
  return (
    '<svg viewBox="0 0 120 160" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" style="display:block;width:100%;height:auto;overflow:visible">' +
    '<path d="M52 88 H68 V120 H84 V130 H68 V138 H80 V148 H68 V154 a4 4 0 0 1 -4 4 H56 a4 4 0 0 1 -4 -4 Z" fill="var(--sun)" stroke="var(--line)" stroke-width="5" stroke-linejoin="round"/>' +
    '<circle cx="60" cy="54" r="42" fill="var(--sun)" stroke="var(--line)" stroke-width="5"/>' +
    '<circle cx="60" cy="22" r="6.5" fill="var(--paper)" stroke="var(--line)" stroke-width="4"/>' +
    '<circle cx="36" cy="64" r="5" fill="var(--owe)" opacity=".55"/><circle cx="84" cy="64" r="5" fill="var(--owe)" opacity=".55"/>' +
    faces[pose] +
    '</svg>'
  );
}

export function mascot(pose: Pose, className = 'mascot'): HTMLSpanElement {
  const el = document.createElement('span');
  el.className = className;
  el.innerHTML = mascotSvg(pose);
  return el;
}
