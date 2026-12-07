# RelayHub Dual-Interface (CLI/TUI & Web GUI) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver a dual-interface RelayHub v2.0 pairing the existing True-Black Minimal Web GUI (with a CLI Connect card in Settings) with a hybrid zero-flicker Split Ops Console TUI and full non-interactive subcommand CLI backed by Smart Attach + Embedded Engine.

**Architecture:** Extend the existing Express/SQLite server with minimal backwards-compatible hooks (`serveGui`, loopback `internalToken`, `PRAGMA busy_timeout`, `RELAYHUB_SILENT_LOGS`, and `qrText` on QR endpoints). Build a unified `relayhub` CLI in `src/cli/` consisting of a typed HTTP/SSE client, a single-owner Smart Attach + Embedded runtime resolver, deterministic subcommands with `--json`, and a pure TypeScript double-buffered ANSI cell-grid Split Ops Console TUI with full keyboard, SGR mouse, `$EDITOR`, and 8-view operational parity.

**Tech Stack:** Node.js `>=24.0.0`, TypeScript 5.8 (`NodeNext` ESM), Express 5, Node `node:sqlite`, `qrcode` (existing), `zod` (existing), React 19 + Tailwind CSS v4 (Web GUI), Vitest 3.

**Spec:** `docs/superpowers/specs/2026-12-07-cli-gui-dual-interface-design.md`

## Global Constraints
- Node.js `>=24.0.0`, ESM (`"type": "module"`), TypeScript `NodeNext` (`tsc -p tsconfig.server.json` & `tsc -p tsconfig.web.json`).
- Zero new runtime/native dependencies — reuse existing `qrcode`, `zod`, `dotenv`, and Node 24 built-ins (`fetch`, `node:tty`, `node:child_process`, `node:crypto`, `node:fs`, `node:os`, `node:path`).
- Strict Anti-AI-Slop rules: zero emojis in CLI/TUI chrome, zero giant ASCII banners, zero nested boxes inside boxes, 95% True-Black/Zinc monochrome (`#09090B`, `#0F0F12`, `#18181B`, `#FAFAFA`, `#A1A1AA`, `#52525B`) + <=5% semantic signal colors (`#34D399`, `#FBBF24`, `#F87171`), hairline Unicode borders (`─ │ ┌ ┐ └ ┘ ├ ┤ ┬ ┴`) and geometric dots (`●`, `○`, `▸`).
- Consistent UI language: English navigation labels (`Overview`, `Compose`, `Sources`, `Destinations`, `Routes`, `Queue`, `Analytics`, `Settings`) + concise Indonesian operational copy (`Autopilot`, `Kurasi`, `Standby`, `Terhubung`, `Menunggu kurasi`).
- Cross-platform: Windows Terminal / PowerShell, macOS, Linux SSH, Docker Alpine (`NO_COLOR` respected, 24-bit Truecolor with automatic 256-color fallback).
- Backwards-compatible REST API, SQLite schema, Docker Compose, and existing Vitest suite.

## Review Focus
1. **Stale `.runtime.json` after a killed process (`SIGKILL` / crash):** `resolveRuntime()` must verify PID liveness and health probe before trusting `.runtime.json`; stale files must be removed and replaced automatically instead of failing.
2. **Terminal resize & narrow widths (`<100 cols` or `<24 rows`):** `CellBuffer` and Split Ops layout must clamp coordinates safely, never write past terminal bounds, and collapse List+Inspector into a single toggleable pane when `cols < 100`.
3. **Control characters / ANSI injection / wide CJK or emoji in user captions:** `CellBuffer.writeText()` must strip ANSI escapes and control chars (`\r`, `\n`, `\x00-\x1f`) and account for wide characters so table columns and right-pane borders never misalign.
4. **`$EDITOR` abort, non-zero exit, or invalid JSON in advanced Route/Watermark edits:** `EditorBridge` must always restore alternate screen + raw mode + mouse tracking even on spawn error, and invalid JSON edits must display a clear validation error toast without losing existing server state.
5. **Unhandled terminal cleanup on crash/exit:** `TerminalSession` must restore cursor visibility, disable SGR mouse mode, exit alternate screen, and disable raw mode idempotently on `q`, `SIGINT`, `SIGTERM`, and uncaught exceptions.

---

### Task 1: Backend Extensions, SQLite Concurrency & Build/Bin Configuration

**Files:**
- Modify: `src/server/db/client.ts`
- Modify: `src/server/logger.ts`
- Modify: `src/server/auth.ts`
- Modify: `src/server/adapters/destinations/whatsapp-baileys.ts`
- Modify: `src/server/adapters/destinations/whatsapp-waha.ts`
- Modify: `src/server/api/routes.ts`
- Modify: `src/server/index.ts`
- Modify: `tsconfig.server.json`
- Modify: `package.json`
- Test: `tests/api.test.ts`

**Interfaces:**
- Produces:
  - `createApp(opts?: { dbPath?: string; dataDir?: string; startLoops?: boolean; dashboardPassword?: string; serveGui?: boolean; internalToken?: string })`
  - `GET /api/health` -> `{ ok: true, time: string, version: string, guiEnabled: boolean }`
  - `GET /api/whatsapp/qr` & `GET /api/wa-accounts/:accountId/qr` -> `{ qrDataUrl: string | null, qrText: string | null }`
  - `localBaileys.getQrText(accountId?: string): string | null`
  - `WahaClient.getQr(): Promise<{ qrDataUrl: string | null; qrText: string | null }>`
  - `process.env.RELAYHUB_SILENT_LOGS === '1'` silences pino stdout output.

- [ ] **Step 1: Write failing tests in `tests/api.test.ts`**
  Add tests verifying:
  - `GET /api/health` returns `ok: true`, `guiEnabled: false` when `createApp({ serveGui: false })` is called, and `version: '2.0.0'`.
  - `GET /` returns `404` when `serveGui: false`.
  - `GET /api/whatsapp/qr` and `GET /api/wa-accounts/primary/qr` include `qrText` property (`null` when disconnected).
  - When `dashboardPassword: 'secret123'` and `internalToken: 'ephemeral-tok'` are configured:
    - Requests without auth get `401`.
    - Requests with `Authorization: Bearer ephemeral-tok` succeed on `/api/overview`, while `/api/auth/status` still reports `enabled: true`.

- [ ] **Step 2: Run tests to verify failure**
  Run: `npx vitest run tests/api.test.ts`
  Expected: FAIL on new assertions (`guiEnabled`, `qrText`, `internalToken`).

- [ ] **Step 3: Implement backend extensions**
  - `src/server/db/client.ts`: add `db.exec('PRAGMA busy_timeout = 5000;');` right after `PRAGMA journal_mode = WAL;`.
  - `src/server/logger.ts`: set `level: process.env.RELAYHUB_SILENT_LOGS === '1' ? 'silent' : (process.env.LOG_LEVEL ?? 'info')`.
  - `src/server/auth.ts`: extend `isRequestAuthenticated(req, secret, internalToken?)` so if `internalToken` is non-empty and `Authorization: Bearer <token>` timing-safe matches `internalToken` from a loopback remote address (`127.0.0.1`, `::1`, `::ffff:127.0.0.1`), return `true`.
  - `src/server/adapters/destinations/whatsapp-baileys.ts`: store `private latestQrText: string | null = null;` set when `qr` arrives, cleared on open/close/disconnect, expose `getQrText()` on `BaileysSessionManager` and `localBaileys.getQrText(accountId)`.
  - `src/server/adapters/destinations/whatsapp-waha.ts`: add `async getQr(): Promise<{ qrDataUrl: string | null; qrText: string | null }>` returning `{ qrDataUrl, qrText: data.value }`, and delegate `getQrDataUrl()` to it.
  - `src/server/api/routes.ts`: accept `serveGui?: boolean` and `internalToken?: string` in `ApiRouterOptions`; pass `internalToken` to `isRequestAuthenticated`; return `{ qrDataUrl, qrText }` on both QR endpoints; return `{ ok: true, time, version: '2.0.0', guiEnabled: Boolean(opts.serveGui ?? true) }` on `/api/health`.
  - `src/server/index.ts`: accept `serveGui?: boolean` and `internalToken?: string` in `createApp`; only mount static `webDistDir` when `opts?.serveGui !== false`; also support `--no-gui` flag when invoked directly.
  - `tsconfig.server.json`: add `"src/cli/**/*"` to `"include"`.
  - `package.json`: add `"bin": { "relayhub": "./dist/cli/index.js" }` and scripts `"cli"`, `"gui"`, `"dev:cli"`, `"dev:gui"`.

- [ ] **Step 4: Run tests and typecheck**
  Run: `npx vitest run tests/api.test.ts` and `npm run typecheck`
  Expected: PASS.

- [ ] **Step 5: Commit**
  `git add` changed files and commit `"feat(server): add headless mode, qrText, internal loopback token, and CLI build config"`.

---

### Task 2: CLI Config, Shared HTTP/SSE Client & Smart Attach / Embedded Runtime

**Files:**
- Create: `src/cli/config.ts`
- Create: `src/cli/client.ts`
- Create: `src/cli/runtime.ts`
- Test: `tests/cli-runtime.test.ts`

**Interfaces:**
- Consumes: `createApp` from `../server/index.js`, `localBaileys` from `../server/adapters/destinations/whatsapp-baileys.js`, all types from `../shared/types.js`.
- Produces:
  - `resolvePackageRoot(): string`, `resolveDefaultDataDir(override?: string): string`
  - `loadCliPrefs(): CliPrefs`, `saveCliPrefs(patch: Partial<CliPrefs>): CliPrefs` (`~/.relayhub/cli.json`)
  - `class RelayHubClient` with typed methods for all REST endpoints + `uploadLocalFile(filePath, kind)` + `subscribeEvents(onEvent, onStatus)` SSE stream client.
  - `resolveRuntime(opts: RuntimeOptions): Promise<RuntimeHandle>` where `RuntimeHandle = { client: RelayHubClient; mode: 'attached' | 'embedded'; url: string; dataDir: string; authRequired: boolean; waitForWhatsAppConnected(accountId?: string, timeoutMs?: number): Promise<WhatsAppSessionStatus>; close(): Promise<void> }`.

- [ ] **Step 1: Write failing tests in `tests/cli-runtime.test.ts`**
  Tests covering:
  - `resolveDefaultDataDir()` defaults to `<repo>/data` even when `process.cwd()` is a temp directory; `--data-dir` overrides it.
  - Smart Attach attaches to an already-running test server (`mode === 'attached'`) and passes `X-Workspace-Id` and `Authorization: Bearer`.
  - Explicit unreachable `--url` fails fast with an error instead of starting embedded mode.
  - Embedded mode starts in-process on a free local port, writes `<dataDir>/.runtime.json`, bypasses SQLite-stored Dashboard Password via `internalToken` for the owner while reporting `auth.enabled === true`, allows a second `resolveRuntime()` call against the same `dataDir` to discover & attach (`mode === 'attached'`), and removes `.runtime.json` on `close()`.
  - Stale `.runtime.json` with a dead PID is cleanly replaced instead of failing (Review Focus #1).

- [ ] **Step 2: Run test to verify failure**
  Run: `npx vitest run tests/cli-runtime.test.ts`
  Expected: FAIL (modules not found).

- [ ] **Step 3: Implement `src/cli/config.ts`, `src/cli/client.ts`, and `src/cli/runtime.ts`**
  - `config.ts`: package-root resolution via `path.resolve(import.meta.dirname, '../..')`, `~/.relayhub/cli.json` read/write helpers, `.runtime.json` read/write/PID-liveness check.
  - `client.ts`: full typed REST client over Node 24 `fetch`, `uploadLocalFile` reading file buffer + MIME detection, and `subscribeEvents` streaming SSE parser with reconnect backoff & latency tracking.
  - `runtime.ts`: `resolveRuntime` implementing priority resolution, health probe, embedded `createApp({ dataDir, serveGui: false, startLoops, internalToken })`, `.runtime.json` single-owner coordination, transient Baileys `waitForWhatsAppConnected` helper for one-shot WA commands, and idempotent `close()`.

- [ ] **Step 4: Run tests to verify pass**
  Run: `npx vitest run tests/cli-runtime.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  Commit `"feat(cli): add shared API/SSE client and smart-attach embedded runtime"`.

---

### Task 3: Non-Interactive Subcommand CLI & Formatter

**Files:**
- Create: `src/cli/args.ts`
- Create: `src/cli/format.ts`
- Create: `src/cli/commands/core.ts`
- Create: `src/cli/commands/resources.ts`
- Create: `src/cli/commands/ops.ts`
- Create: `src/cli/commands/index.ts`
- Create: `src/cli/index.ts`
- Test: `tests/cli-commands.test.ts`

**Interfaces:**
- Consumes: `resolveRuntime`, `RelayHubClient`, `loadCliPrefs`, `saveCliPrefs` from Task 2; `launchTui` (wired in Task 5, stubbed cleanly until then).
- Produces:
  - `parseCliArgs(argv: string[]): ParsedArgs` (global flags: `--url`, `--token`, `--workspace`/`-w`, `--data-dir`, `--port`, `--json`, `--no-color`, `--no-embedded`, `--help`/`-h`, `--version`/`-v`).
  - `formatTable(headers: string[], rows: string[][], opts?: { color?: boolean }): string` (zero emojis, hairline `─`, aligned monospace).
  - `runCli(argv: string[], io?: CliIo): Promise<number>` returning exit code `0`, `1`, or `2`.

- [ ] **Step 1: Write failing tests in `tests/cli-commands.test.ts`**
  Tests covering:
  - `parseCliArgs` parses positional commands, boolean flags, value flags (`--status DRAFT`, `--dest=a,b`), and `-w work1`.
  - Against a running in-memory test server (`--url`):
    - `status --json` returns valid JSON with `counts`, `relayMode`, `whatsapp`, `xAuth`, exit code `0`.
    - `mode review` switches relay mode and `mode --json` confirms `review`.
    - `sources add --type x --target @demo`, `sources list --json`, `sources toggle <id>`, `sources rm <id>` succeed cleanly.
    - `dest add --type discord --name Hook --url https://discord.com/api/webhooks/1/abc`, `dest list --json`, `dest rm <id>`.
    - `routes add`, `routes list --json`, `queue list --json`, `analytics --json`, `settings get --json`, `workspace list --json`.
    - Unknown subcommand returns exit code `2` with concise help hint; human table output contains zero emoji characters.

- [ ] **Step 2: Run test to verify failure**
  Run: `npx vitest run tests/cli-commands.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement CLI args parser, monochrome formatter, subcommand modules, and entrypoint `src/cli/index.ts`**
  - `args.ts`: clean zero-dep flag/positional parser.
  - `format.ts`: monochrome True-Black/Zinc ANSI styling (disabled when `NO_COLOR` or `--no-color` or non-TTY), aligned tables, horizontal ASCII bars for analytics, relative time formatting, privacy masking helper.
  - `commands/core.ts`: `gui` (starts `createApp({ serveGui: true })`, prints URL, `--open` launches browser cross-platform), `server` (`--no-gui`, `--port`), `status`, `mode`, `workspace`, `logs` (live SSE tail).
  - `commands/resources.ts`: `sources` (list/add all 10 types/bulk/sync/preview/toggle/rm), `dest` (list/add all 5 types/test/toggle/rm), `routes` (list/add/batch/toggle/edit/rm).
  - `commands/ops.ts`: `wa` (status/connect/disconnect/qr with `QRCode.toString(qrText, { type: 'terminal', small: true })` + live poll until `CONNECTED`/accounts/add-account/rm-account/channels/groups/resolve), `queue` (list/approve/approve-all/retry/retry-all/send-now), `compose` (with `--file` local upload), `broadcasts` (list/run/toggle/rm), `analytics`, `settings` (get/set/set-x-cookie/set-proxy/set-password/test-x/test-waha/test-alert/cleanup/export/import/diagnostics).
  - `src/cli/index.ts`: `#!/usr/bin/env node` entrypoint dispatching `tui` (default when no subcommand) vs subcommands.

- [ ] **Step 4: Run tests and verify pass**
  Run: `npx vitest run tests/cli-commands.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  Commit `"feat(cli): implement full non-interactive subcommand CLI and formatter"`.

---

### Task 4: Double-Buffered ANSI Cell-Grid TUI Engine Core

**Files:**
- Create: `src/cli/tui/core/theme.ts`
- Create: `src/cli/tui/core/buffer.ts`
- Create: `src/cli/tui/core/renderer.ts`
- Create: `src/cli/tui/core/input.ts`
- Create: `src/cli/tui/core/terminal.ts`
- Create: `src/cli/tui/core/editor.ts`
- Create: `src/cli/tui/core/widgets.ts`
- Test: `tests/tui-core.test.ts`

**Interfaces:**
- Produces:
  - `THEME` palette tokens (`DESIGN.md` True-Black/Zinc + emerald/amber/red) + `detectColorMode()`.
  - `class CellBuffer(width: number, height: number)` with `setCell`, `writeText` (sanitizing ANSI/control chars + wide char width), `fillRect`, `drawBox`, `drawHLine`, `drawVLine`, `clone()`.
  - `class AnsiRenderer` with `renderDiff(next: CellBuffer, prev: CellBuffer | null): string` (wrapped in `\x1b[?2026h...\x1b[?2026l`).
  - `parseInputChunk(chunk: Buffer | string): InputEvent[]` supporting keyboard (`up`, `down`, `left`, `right`, `enter`, `escape`, `tab`, `shift+tab`, `backspace`, `delete`, `pageup`, `pagedown`, `ctrl+k`, `ctrl+c`, printable chars) and SGR mouse (`left`, `wheelUp`, `wheelDown`, `x`, `y`).
  - `class TerminalSession` with `enter()`, `exit()` (idempotent cleanup on signals/exceptions), `suspend()`, `resume()`.
  - `openExternalEditor(session: TerminalSession, initialText: string, ext?: string): Promise<{ text: string; changed: boolean; cancelled: boolean }>` (always resumes terminal cleanly).
  - Widgets: `wrapLines`, `truncateWidth`, `drawList`, `drawBarChart`, `drawKeyValue`, `maskSensitive`.

- [ ] **Step 1: Write failing tests in `tests/tui-core.test.ts`**
  Tests covering:
  - `CellBuffer` strips embedded `\x1b[31m` / `\n` / `\r`, clamps out-of-bounds coordinates safely, handles wide characters without breaking column width (Review Focus #2 & #3).
  - `AnsiRenderer.renderDiff` emits empty output for identical buffers and minimal cursor+SGR delta for single-cell updates, both in Truecolor and 256-color fallback.
  - `parseInputChunk` parses CSI arrows, `Ctrl+K` (`\x0b`), Shift+Tab (`\x1b[Z`), and SGR mouse click/wheel (`\x1b[<0;12;5M`, `\x1b[<64;10;8M`).
  - `TerminalSession.exit()` is idempotent and emits cursor-show + mouse-off + alt-screen-exit sequences (Review Focus #5).
  - `maskSensitive` redacts phone numbers, handles, and tokens when privacy mode is on.

- [ ] **Step 2: Run test to verify failure**
  Run: `npx vitest run tests/tui-core.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement TUI core modules (`src/cli/tui/core/*`)**
  Build `theme.ts`, `buffer.ts`, `renderer.ts`, `input.ts`, `terminal.ts`, `editor.ts`, and `widgets.ts`.

- [ ] **Step 4: Run tests to verify pass**
  Run: `npx vitest run tests/tui-core.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  Commit `"feat(tui): add double-buffered ANSI cell-grid engine, input parser, and editor bridge"`.

---

### Task 5: Split Ops Console Shell, State Store & Global Overlays

**Files:**
- Create: `src/cli/tui/state.ts`
- Create: `src/cli/tui/overlays.ts`
- Create: `src/cli/tui/app.ts`
- Modify: `src/cli/index.ts` (wire `launchTui` into `tui` / default command)
- Test: `tests/tui-shell.test.ts`

**Interfaces:**
- Consumes: `RelayHubClient`, `RuntimeHandle` from Task 2; `CellBuffer`, `AnsiRenderer`, `TerminalSession`, `InputEvent`, `openExternalEditor`, `THEME`, widgets from Task 4.
- Produces:
  - `TuiState`, `TuiTabKey` (`overview | compose | sources | destinations | routes | queue | analytics | settings`), `FocusedPane` (`list | inspector | stream`), `HitRegion` (mouse click regions).
  - `ViewDefinition` interface (`renderList`, `renderInspector`, `handleKey`, `footerHints`) so each view in Tasks 6 & 7 plugs cleanly into the Split Ops Console shell.
  - `launchTui(runtime: RuntimeHandle): Promise<void>`.
  - `renderShellFrame(state: TuiState, width: number, height: number, views: Record<TuiTabKey, ViewDefinition>): { buffer: CellBuffer; hitRegions: HitRegion[] }` (pure, testable frame renderer).

- [ ] **Step 1: Write failing tests in `tests/tui-shell.test.ts`**
  Tests covering:
  - `renderShellFrame` renders 3-pane Split Ops Console cleanly at `120x36`: top status bar (`RELAYHUB`, workspace, mode, WA/X/SSE pills), horizontal tab strip `1 Overview ... 8 Settings`, side-by-side List + Inspector panes, bottom Live Stream pane, and 1-line keybind footer — with zero emojis.
  - Narrow terminal (`84x24`) automatically collapses middle split to single focused pane (`list` or `inspector`) without clipping errors (Review Focus #2).
  - Mouse click hit-regions map tab strip clicks to tab switches and pane clicks to focus switches.
  - Global overlays (`CommandPalette`, `WorkspaceSwitcher`, `RelayModeSwitcher`, `PasswordGate`, `QrModal`, `HelpOverlay`, `FormModal`) render cleanly centered on top of the buffer.

- [ ] **Step 2: Run test to verify failure**
  Run: `npx vitest run tests/tui-shell.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement `src/cli/tui/state.ts`, `src/cli/tui/overlays.ts`, `src/cli/tui/app.ts` and wire `src/cli/index.ts`**
  - Implement full global keybindings (`1-8`, `Tab`, `Shift+Tab`, `h/l`, `j/k`, arrows, `/`, `Ctrl+K` / `:`, `w`, `m`, `p`, `L`, `r`, `?`, `q`), mouse click & wheel routing, live SSE subscription updating `liveEvents` ring buffer + auto-refreshing views, Password Gate modal when attached server requires auth, Terminal QR Modal polling `getWhatsAppQr(accountId)` and rendering `QRCode.toString(qrText, { type: 'terminal', small: true })` until `CONNECTED`.

- [ ] **Step 4: Run tests to verify pass**
  Run: `npx vitest run tests/tui-shell.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  Commit `"feat(tui): add Split Ops Console shell, live SSE stream, and global overlays"`.

---

### Task 6: TUI Views 1–4 (Overview, Compose, Sources, Destinations)

**Files:**
- Create: `src/cli/tui/views/overview.ts`
- Create: `src/cli/tui/views/compose.ts`
- Create: `src/cli/tui/views/sources.ts`
- Create: `src/cli/tui/views/destinations.ts`
- Modify: `src/cli/tui/app.ts` (register views 1–4)
- Test: `tests/tui-views.test.ts`

**Interfaces:**
- Consumes: `ViewDefinition`, `TuiState`, `TuiActions` (modals, `$EDITOR`, API refresh, toast, QR modal) from Task 5.
- Produces: `overviewView`, `composeView`, `sourcesView`, `destinationsView`.

- [ ] **Step 1: Write failing tests in `tests/tui-views.test.ts`**
  Tests rendering each of views 1–4 via `renderShellFrame` with fixture data:
  - `overview`: displays 4 KPI metrics, 3-stage pipeline counts (`Sources -> Routes -> Destinations`), WA & X status, recent deliveries inspector, respects Privacy Mode masking.
  - `compose`: displays scheduled broadcasts list + quick compose form trigger, per-platform character gauge in inspector.
  - `sources`: displays source list with platform tags, filter search, inspector config, and Post Preview Curator sub-mode showing `Sudah dipost` / `Belum dipost`.
  - `destinations`: displays destinations + WhatsApp Account Pool section, QR action hint, and destination config/watermark mode inspector.

- [ ] **Step 2: Run test to verify failure**
  Run: `npx vitest run tests/tui-views.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement Views 1–4 and wire into `app.ts`**
  - `overview.ts`: 4 KPI strip, pipeline bar, WA accounts + X status, recent deliveries list & inspector, quick triggers (`[q]` WA QR, `[x]` X Cookie, `[s]` Sync All).
  - `compose.ts`: Compose broadcast modal / `$EDITOR` caption editing (`[e]`), local media file path upload (`[u]`), multi-destination picker, Send Now vs Recurring Schedule, Scheduled Broadcasts list (`[r]` Run Now, `[Space]` Toggle, `[d]` Delete), inspector live preview + char gauge.
  - `sources.ts`: Filterable source list, `[n]` Add Source modal (all 10 source types), `[b]` Bulk X Import (`$EDITOR` or multiline modal), `[s]` Sync, `[p]` Post Preview Curator (inspect up to 12 posts, `[e]` edit caption, `[Enter]` publish / `[d]` draft), `[Space]` Toggle, `[x]` Delete.
  - `destinations.ts`: Destinations + WA Accounts pool, `[n]` Add Destination (all 5 types), `[a]` Add WA Account, `[q]` Terminal WA QR Modal, `[c]` Auto-Discover WA Channels, `[g]` Auto-Discover WA Groups, `[t]` Test Send, `[Space]` Toggle, `[d]` Delete.

- [ ] **Step 4: Run tests to verify pass**
  Run: `npx vitest run tests/tui-views.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  Commit `"feat(tui): implement Overview, Compose, Sources, and Destinations views"`.

---

### Task 7: TUI Views 5–8 (Routes, Queue/Kurasi, Analytics, Settings)

**Files:**
- Create: `src/cli/tui/views/routes.ts`
- Create: `src/cli/tui/views/queue.ts`
- Create: `src/cli/tui/views/analytics.ts`
- Create: `src/cli/tui/views/settings.ts`
- Modify: `src/cli/tui/app.ts` (register views 5–8)
- Modify: `tests/tui-views.test.ts`

**Interfaces:**
- Consumes: `ViewDefinition`, `TuiState`, `TuiActions`, `openExternalEditor` from Tasks 4 & 5.
- Produces: `routesView`, `queueView`, `analyticsView`, `settingsView`.

- [ ] **Step 1: Add failing tests for views 5–8 in `tests/tui-views.test.ts`**
  Tests covering:
  - `routes`: lists source -> destination routes, shows template & filter summary in inspector, validates JSON payload helper for `$EDITOR` route filter edits (rejects malformed JSON cleanly — Review Focus #4).
  - `queue`: displays status filter tabs (`All`, `DRAFT`, `PENDING`, `DELIVERED`, `FAILED`, `SKIPPED`), highlights selected delivery, shows full caption & media metadata in inspector.
  - `analytics`: renders 7-day Unicode block bar chart (`▇▆▅▃▂▁`) and ranked Top Sources & Top Destinations horizontal bars.
  - `settings`: renders categorized operational settings menu (X Cookie & Proxy, WA Driver & Pool, Watermark, Delivery/Anti-Spam, Security/Password, Maintenance, Backup, Diagnostics) and inspector detail.

- [ ] **Step 2: Run test to verify failure**
  Run: `npx vitest run tests/tui-views.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement Views 5–8 and wire into `app.ts`**
  - `routes.ts`: Route list, `[n]` Add Single/Batch Route, `[Space]` Toggle, `[a]` Toggle Auto-Publish, `[e]` Edit Template & all 18 `RouteFilters` in `$EDITOR` with JSON/Zod validation + clear error toast on invalid JSON, `[d]` Delete.
  - `queue.ts`: `[` / `]` status filter switcher, `[a]` Approve Draft, `[A]` Approve All Drafts, `[e]` Edit Draft caption via `$EDITOR`, `[r]` Retry Failed, `[R]` Retry All Failed, `[s]` Send Now.
  - `analytics.ts`: 7-day bar chart + success rate + Top Sources & Top Destinations horizontal bars.
  - `settings.ts`: Interactive modals for X Cookie paste + Test X, `xProxyUrl`, WA Driver switch (`baileys`/`waha`) + Test WAHA, quick Watermark toggle/text/position + `[e]` `$EDITOR` validated JSON for all 13 watermark fields (noting visual PNG preview in Web GUI), anti-spam/dedup/alert webhook (+ test), Dashboard Password set/change/disable, Maintenance Cleanup, Config Export/Import (local file path), and Diagnostics snapshot.

- [ ] **Step 4: Run tests to verify pass**
  Run: `npx vitest run tests/tui-views.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  Commit `"feat(tui): implement Routes, Queue, Analytics, and Settings views"`.

---

### Task 8: Web GUI CLI Connect Card, README Dual-Interface Docs & Full Verification

**Files:**
- Modify: `web/src/components/SettingsTab.tsx`
- Modify: `README.md`

**Interfaces:**
- Consumes: `authEnabled`, `window.location.origin`, `getActiveWorkspaceId()` in `SettingsTab.tsx`.
- Produces: Copyable **"CLI & Terminal"** card in Web GUI Settings + updated dual-interface documentation in `README.md`.

- [ ] **Step 1: Add compact "CLI & Terminal" card to `web/src/components/SettingsTab.tsx`**
  - Follow `DESIGN.md` True-Black Minimal hairline card style (`surface-panel`, `Terminal` icon from `lucide-react`, zero visual clutter).
  - Show copyable commands using current `window.location.origin` and active workspace:
    - Attach TUI: `npm run cli -- --url <origin>` (and note `relayhub --url <origin>` after `npm link`)
    - Headless server (tanpa GUI): `npm run cli -- server --no-gui`
    - Status & live logs: `npm run cli -- status --url <origin>` / `npm run cli -- logs --url <origin>`
  - When `authEnabled` is true, show a concise hint to pass `--token <password>` or `RELAYHUB_TOKEN`.

- [ ] **Step 2: Update `README.md`**
  - Document the two interfaces clearly (**Web GUI** and **CLI / Split Ops Console TUI**), quick start commands (`npm run gui`, `npm run cli`, `npm link` -> `relayhub`), Smart Attach + Embedded Engine behavior, key TUI shortcuts, and subcommands with `--json`.

- [ ] **Step 3: Full Verification**
  - Run: `npm run typecheck` -> Expected: exit 0.
  - Run: `npm test` -> Expected: all Vitest suites pass.
  - Run: `npm run build` -> Expected: `dist/server`, `dist/cli`, and `dist/web` build cleanly.
  - Run real CLI smoke commands:
    - `node dist/cli/index.js --help`
    - `node dist/cli/index.js --version`
    - `node dist/cli/index.js status --json` (verifying embedded startup, valid JSON output, zero leak, clean exit).

- [ ] **Step 4: Commit**
  Commit `"feat(web,docs): add CLI connect card in Settings and dual-interface README docs"`.
