# RelayHub v2.2 Comprehensive Upgrades Plan

> **For agentic workers:** Autonomous execution enabled via `auto-approve-all`. Follow `verification-before-completion` before every commit and completion claim.

**Goal:** Upgrade RelayHub across 4 high-impact pillars: (1) Analytics observability & range filtering, (2) Routes Visual Pipeline + real server-side Live Template Sandbox, (3) Sources & Destinations unified Slide-Over Inspector Drawers + WatermarkStudio wiring, and (4) SettingsTab modular split + Vite chunk optimization + clean Git hygiene.

**Architecture:** Extend SQLite `Repository` and Express API with backward-compatible `/api/analytics?range=24h|7d|30d` and `POST /api/routes/preview` endpoints; upgrade the React 19 + Tailwind v4 + Animate UI dashboard tabs using the established `Drawer`, `SpotlightCard`, and liquid-glass token primitives; decompose the 131 KB `SettingsTab.tsx` into 4 focused section modules and split vendor bundles in `vite.config.ts`.

**Tech Stack:** TypeScript, Express 5, Node SQLite, React 19, Vite 6, Tailwind CSS v4, `@animate-ui/react`, `motion`, Vitest.

## Global Constraints
- Keep all local edits, typechecks, builds, and Vitest runs inside the standard sandbox.
- Preserve existing API backwards compatibility (`GET /api/analytics` without `range` defaults to `7d`).
- Preserve Dark/Light mode and all 5 accent themes (`emerald`, `blue`, `amber`, `violet`, `mono`) + `prefers-reduced-motion`.
- Never force-push or alter remote repo settings.

## Review Focus
1. Empty database / zero deliveries in selected analytics range (must return `successRate: 100`, 0-filled buckets, empty `topFailureReasons`, no NaN/division by zero).
2. `POST /api/routes/preview` when `sourceId` has 0 synced items in SQLite (must gracefully fall back to a sample post with `isFallback: true` instead of 404/crash).
3. `POST /api/routes/preview` with invalid regex in `filters.regexInclude` / `regexExclude` (must not throw unhandled error; `safeRegex` handles safely).
4. `DestinationsTab` custom watermark override editing via `WatermarkStudio` must preserve `inherit` / `custom` / `off` mode transitions cleanly without wiping saved `watermarkConfig`.
5. Splitting `SettingsTab.tsx` must preserve every prop, form binding, liquid-glass tab animation, and modal mount (`XDeleteTweetsModal` outside `AnimatePresence`).

---

### Task 0: Commit Prior Completed Wave & Git Hygiene
- [ ] Update `.gitignore` to ignore `video/out/`.
- [ ] Stage & commit prior verified changes cleanly (Auto-Watermark Video + Studio, Compose Redesign, Queue Polish, Liquid Glass Nav + Anime.js, Remotion `video/` project).

### Task 1: Upgrade AnalyticsTab & Backend Analytics API (#1)
**Files:**
- Modify: `src/shared/types.ts`
- Modify: `src/server/db/repositories.ts`
- Modify: `src/server/api/routes.ts`
- Modify: `web/src/api.ts`
- Modify: `web/src/components/AnalyticsTab.tsx`
- Test: `tests/api.test.ts`

- [ ] Add `AnalyticsRange` (`'24h' | '7d' | '30d'`) and extend `AnalyticsResponse` (`range`, `platformBreakdown`, `topFailureReasons`, `hourlyHeatmap`).
- [ ] Implement range-aware `repo.getAnalytics(workspaceId, range)` in `repositories.ts` and wire `GET /api/analytics?range=` in `routes.ts`.
- [ ] Add Vitest coverage in `tests/api.test.ts` for `24h`, `7d`, `30d`, `platformBreakdown`, and `topFailureReasons`.
- [ ] Rebuild `AnalyticsTab.tsx` with range selector, CSV export, KPI strip, adaptive bar chart, 24h heatmap, Platform Breakdown, and Top Failure Reasons.

### Task 2: Upgrade RoutesTab with Visual Pipeline & Live Template Sandbox (#2)
**Files:**
- Modify: `src/shared/types.ts`
- Modify: `src/server/api/routes.ts`
- Modify: `web/src/api.ts`
- Modify: `web/src/components/RoutesTab.tsx`
- Test: `tests/api.test.ts`

- [ ] Add `RoutePreviewRequest` / `RoutePreviewResponse` and implement `POST /api/routes/preview` using `passesRouteFilters` + `renderTemplate` against latest DB item or custom text.
- [ ] Add Vitest coverage in `tests/api.test.ts` for `POST /api/routes/preview` (allowed + filtered-out cases).
- [ ] Add `Daftar | Visual Flow` view mode in `RoutesTab.tsx` with interactive 3-column SVG flow graph + real-time Live Template Sandbox in the Route Drawer.

### Task 3: Upgrade SourcesTab & DestinationsTab with Slide-Over Inspector Drawers (#4)
**Files:**
- Modify: `web/src/components/SourcesTab.tsx`
- Modify: `web/src/components/DestinationsTab.tsx`

- [ ] Add clickable row → `Source Inspector Drawer` in `SourcesTab.tsx` (health diagnostics, inline interval editor, 1-klik Preview/Sync/Force Send, Pause/Delete) while keeping clean scannable rows.
- [ ] Add clickable card/row → `Destination Inspector Drawer` in `DestinationsTab.tsx` + wire `WatermarkStudio` for custom per-destination watermark editing, health status, 1-klik Tes Kirim, and connected routes overview.

### Task 4: Split SettingsTab into 4 Modules & Optimize Vite Chunks (#5)
**Files:**
- Create: `web/src/components/settings/shared.ts`
- Create: `web/src/components/settings/SettingsXSection.tsx`
- Create: `web/src/components/settings/SettingsDeliverySection.tsx`
- Create: `web/src/components/settings/SettingsAppearanceSection.tsx`
- Create: `web/src/components/settings/SettingsSystemSection.tsx`
- Modify: `web/src/components/SettingsTab.tsx`
- Modify: `vite.config.ts`

- [ ] Extract all 4 Settings category panels cleanly without changing runtime behavior.
- [ ] Configure `manualChunks` in `vite.config.ts` so no production bundle exceeds 500 kB.

### Task 5: Full Verification & Final Commits
- [ ] Run `npm run typecheck`, `npm run build`, and `npm test` (all green).
- [ ] Commit Tasks 1–4 cleanly in logical commits and report with evidence.
