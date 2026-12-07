# RelayHub Dual-Interface Design: CLI/TUI & Web GUI

**Date**: 2026-12-07
**Status**: Draft (Pending Approval)
**Project Size**: Project (Multi-Subsystem)

---

## 1. Intent & Why

RelayHub v2.0 currently provides a single user interface: a True-Black Minimal Web GUI (`web/`) served by its Node.js 24 Express server (`src/server/`). Operators running RelayHub locally in a terminal, over SSH on a VPS, or inside headless/Docker environments still have to open a browser (or tunnel port `3001`) to monitor pipelines, curate drafts, scan WhatsApp QR codes, compose broadcasts, or manage sources, destinations, and routes.

The user wants **two first-class interfaces** for RelayHub sharing one core engine:
1. **Web GUI** — the existing React 19 + Vite True-Black Minimal dashboard, preserved as-is, plus a compact copyable CLI connection card inside **Settings**.
2. **CLI / Split Ops Console TUI** — a hybrid terminal interface combining:
   - An interactive full-screen **Split Ops Console TUI** (inspired by `lazygit` / `k9s`, styled to match RelayHub's True-Black Minimal `DESIGN.md`) for real-time operations and continuous monitoring.
   - A complete **non-interactive subcommand CLI** (`relayhub status`, `wa`, `sources`, `dest`, `routes`, `queue`, `compose`, `analytics`, `settings`, `logs`) with `--json` output for scripting, SSH one-liners, and automation.

The overriding quality requirement is that the terminal interface must feel **interactive, neat, disciplined, and completely free of AI slop**.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **Dual-Version Experience**: Users can run RelayHub as a Web GUI (`relayhub gui` / `npm run gui` / `npm start`), as an interactive TUI (`relayhub` / `relayhub tui` / `npm run cli`), as a headless API/engine daemon (`relayhub server`), or run both simultaneously against the same server.
- **Smart Attach + Embedded Engine**: Launching the CLI/TUI automatically checks whether a RelayHub server is reachable at the target URL (default `http://localhost:<PORT>`). If running, it attaches via REST + SSE (coexisting with the Web GUI or connecting to a remote VPS/Docker instance). If not running locally, it transparently starts an in-process headless engine (without serving static web files) and shuts it down cleanly on exit.
- **Full Operational Parity (8 Domains)**: Cover Overview, Compose, Sources (including text post preview & bulk X import), Destinations (including WA multi-account pool, channel/group auto-discovery, and scannable terminal QR pairing), Routes, Queue/Kurasi, Analytics (terminal bar charts & sparklines), and Settings, plus global Workspace Switcher, Relay Mode switcher (`Autopilot`, `Kurasi`, `Standby`), Command Palette, and Privacy Mode (`p`).
- **Ergonomic Input**: Keyboard-first (`j/k`, arrows, `1-8`, `Tab`, `h/l`, `/`, `Ctrl+K`, `?`, `q`) plus full SGR mouse click & scroll wheel support, and `e` to edit long captions/compose drafts in `$EDITOR` with clean terminal suspend/resume.
- **Consistent Language & Tone**: Match the Web GUI's mixed Indonesian/English operational vocabulary (English section labels like `Overview`, `Sources`, `Queue`; concise Indonesian status/copy like `Autopilot`, `Kurasi`, `Standby`, `Terhubung`, `Menunggu kurasi`).

### Non-Goals
- Rendering raster images (Watermark Studio live PNG preview) or playing video inside the terminal (Sixel/Kitty image protocols are out of scope; watermark settings & text configuration remain editable in CLI, while visual preview stays in Web GUI).
- Replacing or redesigning the existing Web GUI screens (only adding a CLI Connection info section in `SettingsTab.tsx`).
- Supporting Node.js versions older than `>=24.0.0` (matches existing `package.json` `engines`).

### Anti-Goals (Anti-AI-Slop Rules)
- **Zero emojis** in TUI chrome, status indicators, headers, or CLI tables (use crisp Unicode geometric primitives only: `●`, `○`, `▸`, `─`, `│`, `┌`, `┐`, `└`, `┘`, `├`, `┤`, `┬`, `┴`).
- **Zero oversized ASCII-art banners** consuming vertical screen space.
- **Zero nested boxes inside boxes inside boxes** — flat single-layer hairline panes only.
- **Zero rainbow / neon color schemes** — strictly 95% monochrome True-Black/Zinc (`#09090B`, `#0F0F12`, `#18181B`, `#FAFAFA`, `#A1A1AA`, `#52525B`) and at most 5% semantic signal color (`#34D399` emerald live/ok, `#FBBF24` amber kurasi/pending, `#F87171` red error/failed).
- **Zero flicker** on SSE ticks, resize, or list scrolling; zero raw Pino/Baileys JSON logs leaking onto the alternate screen.

---

## 3. Constraints

- **Runtime**: Node.js `>=24.0.0`, ESM (`"type": "module"`), TypeScript `5.8`, `NodeNext` module resolution.
- **Cross-Platform Terminal Support**: Must work reliably on Windows Terminal / PowerShell, macOS Terminal / iTerm2, Linux SSH (`xterm-256color`, `tmux`, `screen`), and Docker Alpine (`node:24-alpine`).
- **Zero Native / Heavy TUI Dependencies**: No C++ native bindings, no CommonJS legacy toolkits (`blessed`), no extra UI runtime bloat. Reuse existing dependencies (`qrcode` for terminal QR matrices, `zod`, `dotenv`).
- **Backwards-Compatible Backend**: Existing Web GUI (`web/`), REST API contracts, SQLite schema, Docker setup, and Vitest test suite must continue passing without breaking changes.

---

## 4. Approaches Considered

| Approach | Summary | Trade-offs | Decision |
| :--- | :--- | :--- | :--- |
| **A. Custom Double-Buffered ANSI Cell-Grid TUI Engine (Pure TypeScript)** | Built directly on `node:tty` + alternate screen (`\x1b[?1049h`) + SGR mouse (`\x1b[?1000h\x1b[?1006h`) + 2D cell-buffer diffing writing only changed cells per frame. | Requires building ~600–800 lines of modular TUI primitives (`Screen`, `Pane`, `List`, `Modal`, `TextInput`, `Sparkline`), but gives zero flicker, `<40ms` startup, reliable mouse + `$EDITOR` suspend/resume on Windows & Linux, exact Truecolor `DESIGN.md` rendering, zero extra deps, and deterministic unit tests. | **Picked (User Approved)** |
| **B. React Ink (`ink` + Yoga Flexbox)** | Uses React 19 (already in `package.json`) with Yoga layout. | No native mouse click/scroll support, prone to flicker on full-screen SSE updates & Windows Terminal resizes, fragile suspend/resume for `$EDITOR`, adds Yoga WASM dependency tree. | Rejected |
| **C. `blessed` / `neo-blessed`** | Classic Node terminal widget toolkit. | Unmaintained, CommonJS interop issues with ESM Node 24, notorious Windows Terminal & Unicode rendering bugs. | Rejected |

---

## 5. System Architecture

### 5.1 Entrypoints & Distribution (`package.json`)
Add a single unified CLI binary and clear npm scripts:
- `package.json`:
  - `"bin": { "relayhub": "./dist/cli/index.js" }` (with `#!/usr/bin/env node` shebang in `src/cli/index.ts`)
  - `"scripts"`:
    - `"cli": "node dist/cli/index.js"`
    - `"gui": "node dist/cli/index.js gui"`
    - `"dev:cli": "tsx src/cli/index.ts"`
    - `"dev:gui": "npm run dev"`
    - `"build:server": "tsc -p tsconfig.server.json"` (updated `tsconfig.server.json` includes `src/cli/**/*` alongside `src/server/**/*` and `src/shared/**/*`)
    - Keep existing `"dev"`, `"dev:server"`, `"dev:web"`, `"build"`, `"build:web"`, `"start"`, `"typecheck"`, `"test"` untouched.

### 5.2 Backend Extensions (Minimal & Backwards-Compatible)
1. **Headless Option, Internal Embedded Auth & SQLite Concurrency** (`src/server/index.ts`, `src/server/db/client.ts`):
   - Add `serveGui?: boolean` (default `true`) to `createApp`. When `false`, Express serves `/api/*` only without static `dist/web` or SPA fallback.
   - Add `internalToken?: string` to `createApp` / `createApiRouter`: an ephemeral per-process bearer token accepted strictly on loopback requests alongside existing password/cookie auth, so an owning embedded CLI/TUI process is never locked out when Dashboard Password is stored in SQLite, while `/api/auth/status` still accurately reflects password configuration and external callers still require the real password.
   - Add `PRAGMA busy_timeout = 5000;` in `createDatabase` (`src/server/db/client.ts`) to prevent transient SQLite `SQLITE_BUSY` errors.
   - Add `RELAYHUB_SILENT_LOGS=1` support in `src/server/logger.ts`: when enabled (used during embedded TUI mode), `pino` writes to a no-op / ring-buffer stream instead of `process.stdout` so raw JSON logs never corrupt the TUI alternate screen.
   - Support CLI flags via `relayhub server --no-gui --port <n>`.
2. **Terminal QR Field (`qrText`)**:
   - `BaileysSessionManager` (`src/server/adapters/destinations/whatsapp-baileys.ts`): store `latestQrText: string | null` alongside `latestQrDataUrl` whenever a QR string arrives; clear on connect/disconnect. Expose `getQrText(accountId)` on `localBaileys`.
   - `WahaClient` (`src/server/adapters/destinations/whatsapp-waha.ts`): expose `getQr(): Promise<{ qrDataUrl: string | null; qrText: string | null }>` using the existing `?format=raw` response (`data.value`).
   - `GET /api/whatsapp/qr` and `GET /api/wa-accounts/:accountId/qr` return `{ qrDataUrl, qrText }` (100% additive; existing GUI keeps reading `qrDataUrl`).
3. **Health Metadata**:
   - `GET /api/health` returns `{ ok: true, time, version, guiEnabled, mode }` so the CLI can verify it is talking to a RelayHub server and inspect whether GUI is active.

### 5.3 Runtime Resolver: Smart Attach + Embedded Engine (`src/cli/runtime.ts`)
When running `relayhub` (TUI) or any subcommand:
1. **Data Directory Resolution** *(Self-hosted default)*:
   - Priority: `--data-dir <path>` > `process.env.DATA_DIR` > `<packageRoot>/data` (resolved from `import.meta.dirname`, so running linked `relayhub` from any working directory still uses the repository's `./data` instead of creating an accidental empty DB in `cwd`).
2. **Connection Resolution**:
   - Priority: CLI flags (`--url`, `--token`, `--workspace`, `--port`, `--no-embedded`) > Env (`RELAYHUB_URL`, `RELAYHUB_TOKEN`, `RELAYHUB_WORKSPACE`, `PORT`) > Runtime discovery file `<dataDir>/.runtime.json` (if PID is still alive) > Default local URL `http://127.0.0.1:${PORT || 3001}`.
3. **Probe**: Send a fast `GET <url>/api/health` (timeout `1200ms`).
   - **Case 1 — Explicit remote `--url` / `RELAYHUB_URL` unreachable**: Fail fast with clear error message and exit code `1` (never silently spin up a local DB when user explicitly targeted a remote server).
   - **Case 2 — Reachable (`ok: true`)**: Attach in `attached` mode. Check `/api/auth/status`; if password-protected and unauthenticated:
     - In non-interactive subcommand: error with hint to pass `--token` or `RELAYHUB_TOKEN`.
     - In interactive TUI: show a clean masked Password Gate modal, authenticate via `Authorization: Bearer <password>` (already supported in `src/server/auth.ts`), and proceed.
   - **Case 3 — Local default URL unreachable & not `--no-embedded`**:
     - **Single-owner guarantee (Builder call)**: Embedded TUI binds to `127.0.0.1:${PORT || 3001}` (fallback to ephemeral port only if another non-RelayHub process holds that port) and writes `<dataDir>/.runtime.json` (`{ pid, url, mode: 'embedded', startedAt }`), cleaning it up on exit. Any second CLI invocation (`relayhub status`, `relayhub queue approve`, etc.) immediately discovers & attaches to the running embedded TUI — preventing duplicate engines, SQLite locks, and Baileys session conflicts. If `relayhub gui` is run while an embedded headless TUI owns the port, it reports the running PID/port cleanly and suggests exiting the embedded TUI or passing `--port`.
     - Starts in-process via `createApp({ dataDir, serveGui: false, startLoops, internalToken })` with `RELAYHUB_SILENT_LOGS=1` in TUI mode.
     - **One-shot command lifecycle (Builder call)**:
       - Pure DB/HTTP read & CRUD subcommands (`status`, `sources list`, `queue approve`, `analytics`, etc.) start embedded with `startLoops: false` for fast `<300ms` completion.
       - Live-WhatsApp one-shot subcommands (`wa channels`, `wa groups`, `wa resolve`, `dest test` targeting WA, `compose --now` targeting WA): if `waDriver === 'baileys'` and saved auth exists, transiently connect Baileys and wait up to `15s` for `CONNECTED` before executing, then disconnect cleanly. If no saved auth exists, fail with a clear hint to run `relayhub wa qr` (which connects and stays open until paired) or start `relayhub` / `relayhub server`.
     - On TUI exit (`q`, `Ctrl+C`, `SIGTERM`) or subcommand completion, cleanly stop poller, worker, scheduler, Baileys sockets, HTTP server, remove `.runtime.json`, and close SQLite DB.

### 5.4 Shared API & SSE Client (`src/cli/client.ts`)
A typed TypeScript client sharing all types from `src/shared/types.ts`:
- Uses Node 24's built-in `fetch` with `X-Workspace-Id` and optional `Authorization: Bearer <token>`.
- Mirrors all REST endpoints used by `web/src/api.ts` (auth, overview, analytics, diagnostics, workspaces, wa-accounts, whatsapp, sources + preview/publish/bulk, destinations, routes + batch, deliveries/queue, broadcasts, uploads via local file path Buffer, settings, watermark config, maintenance, config export/import).
- **SSE Stream Client (`subscribeEvents`)**: Connects to `GET /api/events` via `fetch` streaming reader with automatic exponential-backoff reconnect (`1s → 2s → 5s`), heartbeat tracking, and latency indicator for the Top Bar.

---

## 6. Non-Interactive Subcommand CLI (`src/cli/commands/`)

Zero external arg-parser dependency needed (clean deterministic parser supporting global flags `--url`, `--token`, `--workspace`, `-w`, `--json`, `--no-color`, `--help`, `-h`, `--version`, `-v`).

### Command Tree
- `relayhub` / `relayhub tui` — Launch Split Ops Console TUI (Smart Attach or Embedded).
- `relayhub gui [--port <n>] [--open]` — Start RelayHub server with Web GUI enabled (`serveGui: true`), print clickable URL, and optionally open default browser (`start` on Windows, `open` on macOS, `xdg-open` on Linux).
- `relayhub server [--port <n>] [--no-gui]` — Run RelayHub server foreground (headless API/engine when `--no-gui`).
- `relayhub status` — Overview metrics, WA & X status, relay mode, active workspace, counts.
- `relayhub mode [autopilot|review|paused]` — Get or switch active workspace relay mode.
- `relayhub workspace list|use <id>|create <name>|delete <id>` — Manage workspaces (`use` persists default workspace to `~/.relayhub/cli.json`).
- `relayhub wa status|connect|disconnect|qr|accounts|add-account|rm-account|channels|groups|resolve <ref> [--account <id>]` — Full WhatsApp account pool management; `wa qr` renders scannable Unicode QR directly in terminal (via `QRCode.toString(qrText, { type: 'terminal', small: true })`) and polls until `CONNECTED`.
- `relayhub sources list|add|bulk|sync <id>|preview <id>|toggle <id>|rm <id>` — Full source management (`add` supports all 10 source types via `--type` + `--target`/`--config`).
- `relayhub dest list|add|test <id>|toggle <id>|rm <id>` — Full destination management (including `--account`, `--watermark-mode`) + test delivery.
- `relayhub routes list|add|batch|toggle <id>|edit <id>|rm <id>` — Create/manage single or multi-source × multi-destination routes (`edit` accepts `--template`, `--filters-json`, or opens `$EDITOR`).
- `relayhub queue list [--status DRAFT|PENDING|DELIVERED|FAILED]|approve <id>|approve-all|retry <id>|retry-all|send-now <id>` — Queue curation & delivery ops.
- `relayhub compose --text <msg> --dest <id1,id2> [--file <localPath>] [--repeat <hours>] [--schedule <iso>] [--now]` — Send or schedule broadcasts, uploading local media files via `POST /api/uploads` when `--file` is given.
- `relayhub broadcasts list|run <id>|toggle <id>|rm <id>` — Manage scheduled broadcasts.
- `relayhub analytics` — 7-day delivery breakdown & top sources/destinations with ASCII bars.
- `relayhub settings get|set|set-x-cookie <raw>|set-proxy <url>|set-password|test-x|test-waha|test-alert|cleanup|export|import <file>|diagnostics` — Runtime settings, X cookie/proxy, watermark config (`set --json` or interactive `$EDITOR`), Dashboard Password, backup/restore, diagnostics.
- `relayhub logs [--raw]` — Live streaming formatted tail of `/api/events`.

### Output Discipline
- Default mode: aligned monospace tables, hairline dividers (`─`), monochrome text with semantic status dots (`●` emerald/amber/red), zero emojis, respects `NO_COLOR` / `--no-color`.
- `--json` mode: pure single JSON document to stdout (or NDJSON for `logs --json`), zero ANSI escape codes, suitable for piping to `jq` or scripts.
- Exit codes: `0` success, `1` runtime/API error, `2` invalid CLI usage/arguments.

---

## 7. Split Ops Console TUI Architecture (`src/cli/tui/`)

### 7.1 Core Double-Buffered ANSI Engine (`src/cli/tui/core/`)
- **`CellBuffer` & `AnsiRenderer`**:
  - Maintains `front` and `back` 2D arrays of `{ char: string; fg?: string; bg?: string; bold?: boolean; dim?: boolean; inverse?: boolean; underline?: boolean }`.
  - Properly handles wide Unicode characters and strips/sanitizes control characters so alignment never drifts.
  - Each frame diffs `back` vs `front`, emits minimal cursor jumps + SGR sequences wrapped in Synchronized Output (`\x1b[?2026h` ... `\x1b[?2026l`, ignored cleanly by terminals that don't support it) -> **zero flicker**.
  - Color support auto-detection: `24-bit Truecolor` (`COLORTERM=truecolor|24bit` or Windows Terminal `WT_SESSION`) with automatic fallback to `256-color` ANSI indices.
- **`TerminalSession`**:
  - Enters alternate screen (`\x1b[?1049h`), hides cursor (`\x1b[?25l`), enables raw mode, enables SGR mouse tracking (`\x1b[?1000h\x1b[?1006h`), listens to `SIGWINCH` / `stdout.on('resize')`.
  - Always restores cursor, disables mouse tracking, exits alternate screen, and restores cooked mode on normal exit, `SIGINT`, `SIGTERM`, and uncaught exceptions.
- **`InputParser`**:
  - Parses UTF-8 keypresses, CSI arrow/PageUp/PageDown/Home/End/Delete/Shift+Tab sequences, `Ctrl+*` chords, `Alt+*`, and SGR mouse packets (`\x1b[<btn;x;yM/m`) for left-click, scroll-up, and scroll-down with hit-testing against pane/tab/row regions.
- **`EditorBridge` (`$EDITOR` Integration)**:
  - Temporarily pauses TUI rendering, restores terminal mode + exits alt-screen, writes initial draft text to a temp file in `os.tmpdir()`, spawns `$VISUAL` / `$EDITOR` (defaulting to `notepad` on Windows if unset, or `nano`/`vi` on POSIX) with `stdio: 'inherit'`, waits for exit, reads updated text, deletes temp file, and cleanly re-enters alt-screen + forces a full redraw.

### 7.2 Visual Palette & Layout Geometry (Mirroring `DESIGN.md`)
- **Color Tokens**:
  - Canvas BG: `#09090B` (or terminal default when `--transparent`/fallback)
  - Elevated / Active Selection BG: `#18181B`
  - Border Hairline: `#27272A` (unfocused pane) / `#52525B` or `#FAFAFA` (focused pane accent border)
  - Primary Ink: `#FAFAFA`
  - Secondary Ink: `#A1A1AA`
  - Muted Ink: `#71717A`
  - Live Signal: `#34D399` (`CONNECTED`, `DELIVERED`, `AUTOPILOT`, `SSE live`)
  - Warn / Curation Signal: `#FBBF24` (`DRAFT`, `KURASI`, `SCAN_QR`, `CONNECTING`)
  - Error Signal: `#F87171` (`FAILED`, `ERROR`, `DISCONNECTED`)
- **Permanent Split Ops Layout**:
  - **Row 1 — Status Header Bar**: `RELAYHUB` · active workspace · relay mode badge (`● AUTOPILOT` / `● KURASI` / `○ STANDBY`) · connection pills (`WA ● ...`, `X ● ...`, `SSE ● live`, `EMBEDDED`/`ATTACHED`, `[PRIVACY]` badge if enabled).
  - **Row 2 — Horizontal View Strip**: `1 Overview`, `2 Compose`, `3 Sources`, `4 Dest`, `5 Routes`, `6 Queue (N)`, `7 Analytics`, `8 Settings` (clickable with mouse, switchable via `1–8`).
  - **Middle Split Area (Flexible height)**:
    - **Left Pane (~48–52% width)**: Interactive list / primary workspace view (selectable via `j/k`, `↑/↓`, mouse click & wheel).
    - **Right Pane (~48–52% width)**: Contextual Inspector showing full details, formatted caption/config, status timeline, and contextual single-key action bar (`[a] Approve`, `[e] Edit`, `[t] Test`, `[d] Delete`, etc.).
    - *Responsive Narrow Mode (`cols < 100`)*: Automatically switches middle area to single focused pane with `Tab` / `Enter` / `Esc` toggling between List and Inspector cleanly without broken wrapping.
  - **Bottom Pane — Live SSE Event Stream (default 5 rows, toggleable `L` between 5 rows / 14 rows / hidden)**:
    - Chronological real-time feed of `source.polled`, `delivery.updated`, `whatsapp.updated`, `settings.updated` events with timestamp, event tag, and summary. Scrollable when focused (`Tab`).
  - **Last Row — Keybind Footer**: Single-line high-signal shortcut bar adapting to the active tab and focused pane.

### 7.3 Full Operational Parity Across All 8 Views
1. **`1 Overview`**:
   - Left pane: 4 KPI metrics (`Sources`, `Routes`, `Delivered 24h`, `Draft/Failed`), 3-stage pipeline summary (`Sources -> Routes -> Destinations`), WhatsApp account pool status, X session status, and quick action triggers (Connect WA QR, Paste X Cookie, Sync All).
   - Right pane: Selected recent delivery / account detail inspector + quick actions.
2. **`2 Compose`**:
   - Left pane: Broadcast composer form (Destination multi-select, Title, Caption with inline editor or `e` -> `$EDITOR`, local file path upload or media URL, Send Now vs Recurring Schedule `4h/6h/12h/24h`) + list of existing Scheduled Broadcasts.
   - Right pane: Live message preview with per-platform character gauge + selected scheduled broadcast details (`[r] Run Now`, `[Space] Toggle`, `[d] Delete`).
3. **`3 Sources`**:
   - Left pane: Filterable (`/`) list of all sources with platform tag, status dot, poll interval, last sync relative time. Actions: `[n]` Add Source (all 10 types), `[b]` Bulk X Import, `[s]` Sync Now, `[p]` Preview Posts, `[Space]` Enable/Disable, `[d]` Delete.
   - Right pane: Source config/health inspector OR inline **Post Preview Curator** (browse up to 12 fetched posts with `Sudah dipost`/`Belum dipost` markers, edit text via `e`, publish immediately or as draft).
4. **`4 Destinations`**:
   - Left pane: Destinations list + WhatsApp Account Pool section. Actions: `[n]` Add Destination (all 5 types), `[q]` Open Terminal QR Modal for WA pairing, `[c]` Auto-Discover WA Channels, `[g]` Auto-Discover WA Groups, `[t]` Send Test Message, `[Space]` Toggle, `[d]` Delete.
   - Right pane: Destination config, watermark override (`inherit`/`custom`/`off`), WA account connection details.
5. **`5 Routes`**:
   - Left pane: Source -> Destination route list with active status, autoPublish/draft badge, filter summary. Actions: `[n]` Add Single/Batch Route, `[Space]` Toggle, `[a]` Toggle Auto-Publish, `[e]` Edit Template & All 18 `RouteFilters` fields in `$EDITOR` (validated JSON/template payload with clear error feedback on save), `[d]` Delete.
   - Right pane: Full route mapping, template variables preview, filters (`skipReplies`, `skipReposts`, `mediaOnly`, keywords, regex, `replaceRules`, quiet hours).
6. **`6 Queue`**:
   - Left pane: Status filter bar (`All`, `DRAFT`, `PENDING`, `DELIVERED`, `FAILED`, `SKIPPED`, switchable with `[` / `]` or click) + delivery list. Actions: `[a]` Approve Draft, `[A]` Approve All Drafts, `[e]` Edit Draft caption (`$EDITOR` or inline), `[r]` Retry Failed, `[R]` Retry All Failed, `[s]` Send Now.
   - Right pane: Full delivery inspector (source, destination, full rendered caption, media count/types, error reason if failed, timestamps).
7. **`7 Analytics`**:
   - Left pane: 7-day daily delivery volume rendered with crisp Unicode block bar charts (`▇▆▅▃▂▁`) showing Delivered vs Failed vs Skipped, success rate, and totals.
   - Right pane: Ranked Top Sources & Top Destinations horizontal bar tables.
8. **`8 Settings`**:
   - Left pane: Categorized operational settings menu (interactive modal forms for daily actions + `[e]` `$EDITOR` validated JSON for full advanced configs):
     - X Session Cookie (interactive paste of raw JSON/cURL/header & test connection) + `xProxyUrl` edit
     - WhatsApp Driver (`baileys` / `waha`) & Multi-Account Pool (add/remove/connect/disconnect/QR)
     - Watermark Config (interactive quick toggles for enabled/mode/text/position + `[e]` `$EDITOR` JSON for all 13 fields; visual PNG preview noted as Web GUI feature)
     - Anti-spam delay, retry limits, dedup window, alert webhook (with test)
     - Security: Dashboard Password status + set/change/disable action (`PUT /api/auth/password`)
     - Maintenance Cleanup, Config Export/Import (local JSON file path), Diagnostics snapshot.
   - Right pane: Active setting detail, diagnostic health checks, and edit/test actions.

### 7.4 Global Overlays & Features
- **Command Palette (`Ctrl+K` or `:`)**: Fuzzy-searchable action launcher (switch tab, switch workspace, change mode, open WA QR, approve all drafts, retry failed, sync all, toggle privacy, quit).
- **Workspace Switcher (`w`)**: Modal to switch active workspace, create a new workspace, or delete non-default workspace (immediately reloads all panes & updates `X-Workspace-Id`).
- **Relay Mode Switcher (`m`)**: Instant cycle/modal between `Autopilot`, `Kurasi`, and `Standby`.
- **Terminal QR Modal (`q` on Dest/WA or via Command Palette)**: Connects/polls `/api/wa-accounts/:id/qr`, renders scannable Unicode QR via `QRCode.toString(qrText, { type: 'terminal', small: true })` centered in a high-contrast dark/light frame, auto-closes with success toast when SSE/poll reports `CONNECTED`.
- **Privacy Mode (`p`)**: Masks phone numbers (`+62***412`), handles (`@***`), webhook URLs, tokens, and cookies across all panes & live stream.
- **Help Overlay (`?`)**: Concise grouped keybinding reference.

---

## 8. Web GUI Additions & Fixes

1. **Bugfix — Drawer Focus Loss & Sources Form Alignment (`Drawer.tsx`, `SourcesTab.tsx`)**:
   - Fixed `Drawer.tsx` `useEffect` depending on unstable inline `onClose` callback (which stole focus back to the drawer container and toggled body overflow on every single keystroke inside `Sources`, `Destinations`, `Routes`, and `Overview` drawers); now stores `onClose` in a ref and depends solely on `[open]`, with `outline-none` on the drawer shell.
   - Fixed `SourcesTab.tsx` 2-column `Label Sumber` / `Interval Cek` grid where 5 preset pills next to the label caused uneven wrapping and misaligned inputs; preset pills now sit cleanly underneath the interval input so both fields align on the exact same baseline.
2. **CLI & Terminal Section in `SettingsTab.tsx`**:
   - Add a clean, compact **"CLI & Terminal"** section inside `SettingsTab.tsx` (strictly following `DESIGN.md` True-Black Minimal hairline style, no extra visual clutter):
   - Displays copyable one-click commands tailored to self-hosted local/VPS usage and the current server origin (`window.location.origin`) + active workspace:
     - Attach TUI dari folder repo: `npm run cli -- --url <origin>` (atau `relayhub --url <origin>` setelah `npm link`)
     - Jalankan mode headless tanpa GUI: `npm run cli -- server --no-gui`
     - Cek status & live logs: `npm run cli -- status --url <origin>` / `npm run cli -- logs --url <origin>`
   - If Dashboard Password auth is enabled, displays a concise hint to pass `--token <password>` or set `RELAYHUB_TOKEN`.

---

## 9. Testing & Verification Strategy

- **Unit Tests (Vitest)**:
  - `CellBuffer` & `AnsiRenderer` diffing, Unicode width handling, truncation, Truecolor & 256-color output, and zero-emoji discipline.
  - `InputParser` for arrow keys, Vim navigation, `Ctrl+K`, and SGR mouse click/scroll sequences.
  - CLI argument parser & subcommand handlers (mocked HTTP server / `createApp({ startLoops: false })`) including `--json` output and exit codes.
  - Smart Attach vs Embedded runtime resolution & clean teardown.
  - Backend extensions: `serveGui: false`, `qrText` returned by `/api/whatsapp/qr` and `/api/wa-accounts/:id/qr`, `/api/health` metadata.
- **Verification**:
  - `npm run typecheck` (server + cli + web)
  - `npm test` (existing + new CLI/TUI/server tests)
  - `npm run build` (full server + cli + web bundle)
  - Real terminal smoke verification of CLI subcommands (`status`, `sources list`, `analytics`, `--json`) and TUI boot/render/clean exit.

---

## 10. Left to the Builder

- Exact internal file layout inside `src/cli/tui/core/`, `src/cli/tui/views/`, `src/cli/tui/modals/`, and `src/cli/commands/`.
- Persistence path for user CLI preferences (e.g. default workspace from `relayhub workspace use`) — recommended `~/.relayhub/cli.json` (respecting `XDG_CONFIG_HOME` / `APPDATA` or `os.homedir()`).
- Exact keyboard shortcuts for secondary CRUD actions within each view as long as global navigation (`1-8`, `Tab`, `j/k`, `↑/↓`, `/`, `Ctrl+K`, `w`, `m`, `p`, `L`, `?`, `q`, `e`) remains consistent and documented in the footer and `?` Help Overlay.
- README.md updates documenting both GUI and CLI/TUI usage clearly.
