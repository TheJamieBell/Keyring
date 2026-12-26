// Guide pages and the guides hub: homepage styles plus the guide layer, and two anonymous counts (a guide was viewed; its button was used).
import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/figtree';
import './home.css';
import './guide.css';
import { track } from '../analytics/track';
import { trackArrival, trackToolLinks } from '../analytics/source';
import type { EventName } from '../analytics/events';

const slug = document.body.dataset.guide;
if (slug) track(`guide_view:${slug}` as EventName);
trackArrival();
trackToolLinks('guide');
document.querySelectorAll<HTMLElement>('[data-cta]').forEach((a) =>
  a.addEventListener('click', () => track(`tool_open:${a.dataset.cta || 'split'}` as EventName)),
);
