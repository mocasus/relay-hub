import type { TuiTabKey, ViewDefinition } from '../state.js';
import { composeView } from './compose.js';
import { destinationsView } from './destinations.js';
import { overviewView } from './overview.js';
import { sourcesView } from './sources.js';

function placeholderView(title: string): ViewDefinition {
  return {
    title,
    footerHints: '[j/k] Gerak',
    renderList: (buf, rect) => {
      buf.writeText(rect.x, rect.y, `Memuat ${title}...`);
    },
    renderInspector: (buf, rect) => {
      buf.writeText(rect.x, rect.y, `Inspector ${title}`);
    },
    handleKey: () => false,
  };
}

export function createAllViews(): Record<TuiTabKey, ViewDefinition> {
  return {
    overview: overviewView,
    compose: composeView,
    sources: sourcesView,
    destinations: destinationsView,
    routes: placeholderView('ROUTES'),
    queue: placeholderView('QUEUE'),
    analytics: placeholderView('ANALYTICS'),
    settings: placeholderView('SETTINGS'),
  };
}
