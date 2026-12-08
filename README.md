<p align="left">
  <img src="./web/public/favicon.svg" alt="RelayHub" width="44" height="44" />
</p>

# RelayHub

Self-hosted multi-platform auto-post hub (**v2.1**) running on Node.js 24's built-in SQLite (`node:sqlite`), Express, React, and a native **Split Ops Console TUI**. Monitor **10 native sources** and publish automatically to **5 native destinations** with multi-workspace isolation, a multi-account WhatsApp pool, background daemon management, local media uploads, and server-side PNG/text watermarking. Zero PostgreSQL or Redis required.

<p align="left">
  <a href="https://github.com/mocasus/relay-hub/releases"><img src="https://img.shields.io/badge/version-2.1.0-18181b?style=flat" alt="Version 2.1.0" /></a>
  <img src="https://img.shields.io/badge/node-%3E%3D24.0.0-18181b?style=flat" alt="Node.js >=24" />
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-18181b?style=flat" alt="MIT License" /></a>
  <a href="https://github.com/mocasus/relay-hub/stargazers"><img src="https://img.shields.io/github/stars/mocasus/relay-hub?style=flat&color=18181b" alt="GitHub Stars" /></a>
</p>

[Architecture](#architecture) · [Supported Platforms](#supported-platforms) · [Screenshots](#screenshots) · [Quick Start](#quick-start) · [Configuration](#environment-variables) · [Star History](#star-history)

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="./docs/screenshots/overview-light.png">
    <img src="./docs/screenshots/overview-dark.png" alt="RelayHub Overview — True-Black Minimal Dashboard" width="100%" />
  </picture>
</p>

---

## Architecture

```text
  Sources (X · YouTube · Telegram · Bluesky · IG · TikTok · Threads · GitHub · RSS · Webhook)
         │  workspace-scoped polling + baseline seed (or instant push via /api/webhooks/in/:id)
         ▼
    Route Engine   ──▶  Multi-Source × Multi-Destination Fan-Out + Auto-Thread X combiner
         │              Cross-Source Auto-Dedup + RT-prefix stripping + Quiet Hours
         ▼
   Media & Queue  ──▶  Per-Workspace Relay Mode (Autopilot · Kurasi · Standby)
         │              Local Upload Library + Sharp Watermark (Text / PNG Logo / Per-Dest Override)
         ▼
  Destinations    ──▶  Multi-Account WhatsApp (Channels & Groups) · Telegram · Discord · Webhook Out
```

---

## Supported Platforms

### Sources (10)

| Platform | Adapter | Ingestion Method |
| :--- | :--- | :--- |
| **X (Twitter)** | `x` | `rettiwt-api` with 1-paste Cookie parser (JSON, cURL, raw header, Base64), bulk import up to 100 handles, staggered polling, transient retry + `fetch` fallback, and Auto-Thread stitching |
| **YouTube** | `youtube` | Official Channel Atom Feed (accepts `@handle`, channel URL, or `UC...` ID, no API key) |
| **Telegram Public** | `telegram-public` | Public channel preview (`t.me/s/...`) without a Bot Token |
| **Bluesky** | `bluesky` | Official public ATProto feed API |
| **Instagram** | `instagram` | Public profile fetch with optional `sessionid` cookie or RSS bridge |
| **TikTok** | `tiktok` | Public profile embed fetch with optional RSS bridge |
| **Threads** | `threads` | Public profile fetch with optional RSS bridge |
| **GitHub Releases** | `github-releases` | GitHub Releases API with automatic Atom Feed fallback (`owner/repo`) |
| **RSS / Atom** | `rss` | Standard RSS 2.0 and Atom feeds, including third-party bridges |
| **Inbound Webhook** | `webhook` | Secret-tokenized `POST /api/webhooks/in/:sourceId` endpoint for n8n, Make, Zapier, or custom scripts |

### Destinations (5)

| Platform | Adapter | Capabilities |
| :--- | :--- | :--- |
| **WhatsApp Channels** | `whatsapp-channel` | `@newsletter` publishing via embedded Baileys or WAHA, auto-discovery for `OWNER`/`ADMIN` channels, invite link resolver |
| **WhatsApp Groups** | `whatsapp-group` | `@g.us` publishing with 1-click group scan from any linked WhatsApp account |
| **Telegram** | `telegram` | Bot API text, photo, and MP4 video delivery |
| **Discord** | `discord` | Webhook embeds and media attachments |
| **Outbound Webhook** | `webhook-out` | Structured JSON `POST` payload with optional secret header |

---

## Core Capabilities

### Multi-Workspace & WhatsApp Account Pool
Separate Sources, Destinations, Routes, Queue, Compose, Analytics, Relay Mode (`Autopilot`, `Kurasi`, `Standby`), and default Watermark per brand through the sidebar **Workspace Switcher**. Link multiple WhatsApp numbers in isolated per-workspace pools (`data/baileys-auth-<id>`) while sharing global X session cookies. Existing v1.x databases and Baileys sessions migrate automatically without losing routes or requiring a QR re-scan.

### Routing, Deduplication & Media Curation
- **Multi-Route Fan-Out**: Map multiple sources to multiple destinations in one batch (`POST /api/routes/batch`) with per-route templates, media/keyword/regex filters, URL stripping, find-and-replace rules, and overnight Quiet Hours.
- **Cross-Source Anti-Double-Post**: Fingerprints normalized captions (SHA-256) and canonical URLs across a configurable `1–168h` window (default `48h`) so mirrored posts never double-publish to the same destination.
- **Rich Preview Curator (`Sources → Pratinjau`)**: Inspect up to 12 recent posts with proxied image zoom and `<video>` playback, see `Sudah dipost` / `Belum dipost` state, edit captions inline, and publish single or selected items on demand.

### Compose Studio, Local Uploads & Sharp Watermarking
- **Local Media Library (`data/uploads/`)**: Drag-and-drop photos (up to 15 MB) and MP4 videos (up to 50 MB) directly in Compose. Files ship as native buffers to Baileys, WAHA, Telegram, and Discord with no external media host.
- **Broadcast Scheduler**: Use 5 built-in or custom templates, formatting shortcuts (`*Bold*`, `_Italic_`, `~Strike~`, `` `Mono` ``), per-platform character gauges, and recurring schedules (`4h`, `6h`, `12h`, daily) persisted in SQLite.
- **Watermark Studio (`sharp`)**: Composite **Text**, **Transparent PNG Logo**, or **Logo + Text** with 6 font families, 4 presets, 6 positions, live preview, and per-destination overrides (`Ikuti Default`, `Custom Khusus`, `Nonaktif`).

### Operations, Privacy & Accessibility
- **Display & Privacy**: True-Black Dark and WCAG AAA Light themes, 5 calibrated accent themes, Compact/Comfortable density, Telegram-style privacy blur, Auto-Blur on tab switch, live GitHub star counter, dynamic mode SVG favicon, and `375px` mobile support.
- **Maintenance, Auto-Alerts & Backoff**: Anti-spam delay + random jitter, per-source exponential auto-backoff on repeated poll failures (`5m`–`30m`), throttled alert webhooks (`alertWebhookUrl`) for permanent delivery failures, expired X cookies, and WhatsApp phone logouts, plus secret-redacted JSON config export/import, SQLite log cleanup, and `/api/diagnostics`.

---

## Screenshots

<table>
  <tr>
    <td width="50%">
      <strong>Compose Studio & Scheduler</strong><br />
      <img src="./docs/screenshots/compose-dark.png" alt="RelayHub Compose — Templates, Formatting Toolbar & Multi-Channel Preview" width="100%" />
    </td>
    <td width="50%">
      <strong>Destinations & WA Auto-Discovery</strong><br />
      <img src="./docs/screenshots/destinations-dark.png" alt="RelayHub Destinations — Platform Summary, WA Auto-Discovery & Inline Edit" width="100%" />
    </td>
  </tr>
  <tr>
    <td width="50%">
      <strong>Multi-Source × Multi-Destination Routes</strong><br />
      <img src="./docs/screenshots/routes-dark.png" alt="RelayHub Routes — Multi-Destination Picker & Anti-Duplicate Rules" width="100%" />
    </td>
    <td width="50%">
      <strong>7-Day Delivery Analytics</strong><br />
      <img src="./docs/screenshots/analytics-dark.png" alt="RelayHub 7-Day Analytics & Top Sources/Destinations" width="100%" />
    </td>
  </tr>
</table>

<p align="center">
  <strong>Watermark Studio & Runtime Settings</strong><br />
  <img src="./docs/screenshots/settings-dark.png" alt="RelayHub Auto Photo Watermark Studio & Settings" width="100%" />
</p>

---

## Quick Start

### Option A: Local Setup (Web GUI + CLI / TUI — No Docker)

Requires **Node.js 24+**.

```bash
git clone https://github.com/mocasus/relay-hub.git
cd relay-hub
cp .env.example .env
npm install
npm run build

# Buka menu interaktif (pilih: CLI TUI / Web GUI / Keduanya / Headless / Background Daemon)
npm start            # atau: npm run run / npm run relayhub

# Atau langsung jalankan salah satu mode tanpa menu:
npm run gui          # Versi Web GUI (http://localhost:3001)
npm run cli          # Versi Split Ops Console TUI (Smart Attach / Embedded)
npm run daemon -- start   # Jalankan di background (tutup terminal tetap aktif)
npm run daemon -- status  # Cek status, PID, URL, dan uptime daemon
npm run daemon -- stop    # Hentikan background daemon
```

Optional global command (`relayhub`) from any folder:

```bash
npm link
relayhub                       # Split Ops Console TUI (Smart Attach / Embedded)
relayhub launch                # Menu interaktif pilih mode tampilan
relayhub daemon start          # Jalankan background daemon (Web GUI + Engine)
relayhub daemon logs           # Lihat 50 baris log daemon terakhir
relayhub gui --open            # Jalankan Web GUI & buka browser otomatis
relayhub server --no-gui       # Jalankan engine + API headless (tanpa Web GUI)
relayhub status                # Ringkasan koneksi, pipeline, dan antrean
relayhub wa qr                 # Scan QR WhatsApp langsung dari terminal
relayhub queue approve-all     # Setujui semua draft kurasi
relayhub logs                  # Stream SSE event real-time
```

#### Dual-Interface Highlights (CLI / TUI)

```text
◆ RELAYHUB · default · ● AUTOPILOT         WA ● CONNECTED +62812... · X ● OK · SSE ● 8ms · ATTACHED
  1 Overview  2 Compose  3 Sources  4 Dest  5 Routes  6 Queue(2)  7 Analytics  8 Settings     ? Help
╭─ ● OVERVIEW ─────────────────────────────────╮ ╭─ INSPECTOR ─────────────────────────────────────╮
│  4 SOURCES   2 ROUTES   3 DEST   18 SENT 24H │ │  PIPELINE HEALTH · default                      │
│  ─────────────────────────────────────────── │ │  WhatsApp  ● CONNECTED (+62812...)              │
│  ▎ ● @technews    X     12m lalu             │ │  X Cookie  ● AKTIF                              │
│    ● github-rel   GH    28m lalu             │ │  Queue     2 Draft · 0 Pending · 0 Failed       │
╰──────────────────────────────────────────────╯ ╰─────────────────────────────────────────────────╯
╭─ LIVE STREAM · SSE (12) ─────────────────────────────────  ALL  DEL  ERR  WA ─ [F] filter · [L] ─╮
│  12:34:08  DELIVERED   delivery 9a1f2c0b · DELIVERED                                             │
╰──────────────────────────────────────────────────────────────────────────────────────────────────╯
 1-8 Tab  Tab Pane  / Cari  ^K Cmd  w Ws  m Mode  p Priv  F Flt  L Log  ? Help  q Keluar
```

- **Split Ops Console TUI**: True-Black `#09090B` / `#111114` double-buffered 3-pane terminal UI (`1–8` tabs, permanent List + Inspector + filterable Live SSE Stream `F` / `L`), keyboard (`j/k`, `Tab`, `/`, `Ctrl+K`, `w`, `m`, `p` Privacy Mode, `?`) + mouse click/scroll + **Inline Multi-Line Editor (`e`, `Ctrl+S`)** and external `$EDITOR` (`E`).
- **Background Daemon + Smart Attach**: Start RelayHub permanently in the background (`relayhub daemon start`), then open/close the TUI anytime (`relayhub`) without interrupting auto-posting. Automatically attaches to running local/Docker/VPS instances (`--url`, `--token` / `RELAYHUB_TOKEN`, `-w`) or spawns an embedded engine if none is running.
- **Scriptable Subcommands**: Every non-interactive subcommand (`status`, `mode`, `workspace`, `daemon`, `wa`, `sources`, `dest`, `routes`, `queue`, `compose`, `broadcasts`, `analytics`, `settings`, `logs`) supports `--json` and respects `NO_COLOR`.

For development hot-reloading, run `npm run dev` (Web GUI on `http://localhost:5173`) or `npm run dev:cli` (TUI via `tsx`).

### Option B: Docker Compose with WAHA (Recommended for VPS)

```bash
git clone https://github.com/mocasus/relay-hub.git
cd relay-hub
cp .env.example .env
# Set a strong WAHA_API_KEY in .env before starting
docker compose up -d --build
```

The dashboard runs on `http://<server-ip>:3001` connected to the bundled `waha` container. SQLite data persists in `./data`, and WhatsApp sessions persist in the `waha_sessions` volume.

---

## First-Time Setup

Use the **Persiapan 1-Klik** panel directly on **Overview**, or complete each step manually:

1. **Pair WhatsApp (`Overview` → `Hubungkan via QR`)**: Link your phone under *Perangkat Tertaut*. In Baileys mode, RelayHub identifies as `Chrome` (`Relayhub mocasus`), and the QR modal provides a 1-click copy helper if WhatsApp Business prompts for a device nickname.
2. **Paste X Cookies (`Overview` → `Tempel Cookie X` or `Settings`)**: Sign in to `x.com` on a secondary account, copy cookies with **Cookie-Editor (Export JSON)** or DevTools **Copy as cURL**, paste into the single box, and click **Simpan & Tes Cookie**.
3. **Add Destinations & Routes (`Setup 1-Klik` / `Destinations` / `Sources`)**: Auto-import owned/admin WhatsApp Channels or Groups in 1 click, or run **Setup Jalur Auto-Post (1-Klik)** to create Sources, Destination, and Routes together.

See [CHANGELOG.md](./CHANGELOG.md) for the full release history (`v1.0.0` – `v2.1.0`).

---

## WhatsApp Driver Comparison

| Feature | Baileys Embedded (`WA_DRIVER=baileys`) | WAHA (`WA_DRIVER=waha`) |
| :--- | :--- | :--- |
| Requires Docker | No | Yes (bundled in `docker-compose.yml`) |
| Channel & group auto-discovery | Supported (MEX GraphQL + group metadata) | Supported (REST API) |
| Invite link resolver | Supported | Supported |
| Multi-account pool | Supported (`data/baileys-auth-<id>`) | Session-based |
| Recommended environment | Local machine / quick setup | Production VPS |

---

## Route Templates & Filters

Available template variables:

| Variable | Description |
| :--- | :--- |
| `{{text}}` | Post text after `stripUrls`, `stripRtPrefix`, and `replaceRules` transforms |
| `{{authorName}}` | Display name of the author or feed title |
| `{{authorHandle}}` | Author handle (`username` on X, channel/feed identifier elsewhere) |
| `{{url}}` | Direct link to the original post |
| `{{publishedAt}}` | ISO-8601 publication timestamp |

Per-route filter and transform options:

- **Post Types**: `skipReplies`, `skipReposts`, `skipQuotes`, `combineThreads`
- **Media**: `mediaOnly`, `mediaTypes` (`all` | `image` | `video`)
- **Text Bounds**: `minTextLength`, `maxTextLength`
- **Keywords & Regex**: `includeKeywords`, `excludeKeywords`, `regexInclude`, `regexExclude`
- **Text Transforms**: `stripUrls`, `stripRtPrefix`, `replaceRules` (`find => replace` pairs)
- **Quiet Hours**: `quietHoursStart` – `quietHoursEnd` (`HH:MM`, supports overnight ranges such as `23:00` → `06:00` by deferring `next_attempt_at`)

---

## Environment Variables

Runtime settings can also be edited live from **Settings** (persisted in SQLite, overriding `.env` defaults).

| Variable | Default | Description |
| :--- | :--- | :--- |
| `PORT` | `3001` | HTTP server and production dashboard port |
| `DATA_DIR` | `./data` | Directory for `relayhub.db`, uploads, and Baileys auth files |
| `WA_DRIVER` | `baileys` | WhatsApp transport driver (`baileys` or `waha`) |
| `WAHA_BASE_URL` | `http://localhost:3000` | WAHA server base URL (`http://waha:3000` in Compose) |
| `WAHA_API_KEY` | `change-this-secret-key` | Shared API key for WAHA authentication |
| `WAHA_SESSION` | `default` | WAHA session name |
| `X_COOKIE_AUTH_TOKEN` | _(empty)_ | Browser `auth_token` cookie for authenticated X reads |
| `X_COOKIE_CT0` | _(empty)_ | Browser `ct0` CSRF cookie paired with `auth_token` |
| `X_PROXY_URL` | _(empty)_ | Optional HTTP/HTTPS/SOCKS proxy URL for X polling (also editable in Settings) |
| `DASHBOARD_PASSWORD` | _(empty)_ | Optional login password to lock the dashboard and API with an HttpOnly session cookie |
| `MIN_SEND_DELAY_MS` | `15000` | Minimum anti-spam gap (ms) + random jitter per channel |

---

## Project Structure

```text
src/
├── shared/
│   ├── types.ts                     # Shared API & domain contracts
│   └── x-cookie.ts                  # Multi-format X cookie parser (JSON/cURL/header/Base64)
└── server/
    ├── index.ts                     # Express bootstrap & graceful shutdown
    ├── db/                          # Node 24 SQLite schema, migrations & repository layer
    ├── api/routes.ts                # REST API, uploads, bulk import, diagnostics, SSE (/api/events)
    ├── engine/                      # SourcePoller, DeliveryWorker, BroadcastScheduler, dedup, watermark
    └── adapters/
        ├── sources/                 # X, YouTube, Telegram Public, Bluesky, IG, TikTok, Threads, GitHub, RSS, Webhook
        └── destinations/            # WhatsApp Channels & Groups (Baileys/WAHA), Telegram, Discord, Webhook Out
web/                                 # React 19 + Vite + Tailwind CSS v4 (Dark/Light)
docs/screenshots/                    # Dashboard captures used in README
tests/                               # Vitest unit, engine, and API smoke tests
```

---

## Scripts & Verification

```bash
npm run typecheck   # Type-check server and web TypeScript configs
npm test            # Run Vitest suite
npm run build       # Build server (tsc) and web bundle (vite)
```

---

## Operational Notes

- Unofficial X scraping and WhatsApp Web automation carry platform rate-limit and account-restriction risks. Use a dedicated secondary X account for cookies and keep `MIN_SEND_DELAY_MS` conservative.
- RelayHub is designed for trusted local or private network deployments. If exposing port `3001` on a VPS, place it behind a reverse proxy with authentication (Caddy, Nginx, or Tailscale).

---

## Star History

<a href="https://www.star-history.com/#mocasus/relay-hub&Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=mocasus/relay-hub&type=Date&theme=dark" />
    <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/svg?repos=mocasus/relay-hub&type=Date" />
    <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=mocasus/relay-hub&type=Date" width="100%" />
  </picture>
</a>

---

## License

[MIT](./LICENSE)
