import type { TuiTabKey, ViewDefinition } from '../state.js';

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
    overview: placeholderView('OVERVIEW'),
    compose: placeholderView('COMPOSE'),
    sources: placeholderView('SOURCES'),
    destinations: placeholderView('DESTINATIONS'),
    routes: placeholderView('ROUTES'),
    queue: placeholderView('QUEUE'),
    analytics: placeholderView('ANALYTICS'),
    settings: placeholderView('SETTINGS'),
  };
}
