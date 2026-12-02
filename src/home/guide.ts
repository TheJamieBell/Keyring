// Guide pages: homepage styles plus two anonymous counts (a guide was viewed; its button was used).
import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/dm-sans';
import './home.css';
import { track } from '../analytics/track';
import type { EventName } from '../analytics/events';

const slug = document.body.dataset.guide;
if (slug) track(`guide_view:${slug}` as EventName);
document.querySelectorAll<HTMLElement>('[data-cta]').forEach((a) =>
  a.addEventListener('click', () => track(`tool_open:${a.dataset.cta || 'split'}` as EventName)),
);
