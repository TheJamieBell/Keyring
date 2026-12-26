// Styles for small static pages (404) that share the homepage's look, plus the guide/hub/404 layer.
import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/figtree';
import './home.css';
import './guide.css';
import { smoothScrollAfterLoad } from './ready';

// In-page links glide only after load and the first tap or key press, so the first jump to a #fragment is instant.
smoothScrollAfterLoad();
