import type { TuiTabKey, ViewDefinition } from '../state.js';
import { analyticsView } from './analytics.js';
import { composeView } from './compose.js';
import { destinationsView } from './destinations.js';
import { overviewView } from './overview.js';
import { queueView } from './queue.js';
import { routesView } from './routes.js';
import { settingsView } from './settings.js';
import { sourcesView } from './sources.js';

export function createAllViews(): Record<TuiTabKey, ViewDefinition> {
  return {
    overview: overviewView,
    compose: composeView,
    sources: sourcesView,
    destinations: destinationsView,
    routes: routesView,
    queue: queueView,
    analytics: analyticsView,
    settings: settingsView,
  };
}
