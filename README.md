<p align="left">
  <img src="./web/public/favicon.svg" alt="RelayHub" width="44" height="44" />
</p>

# RelayHub

Self-hosted multi-platform auto-post hub built on Node.js 24 (`node:sqlite`), Express, React, and a native terminal console. Monitor **10 sources** and publish automatically to **5 destinations** with multi-workspace isolation, a multi-account WhatsApp pool, local media uploads, and Sharp watermarking—no PostgreSQL or Redis required.

<p align="left">
  <a href="https://github.com/mocasus/relay-hub/releases"><img src="https://img.shields.io/badge/version-2.3.0-18181b?style=flat&labelColor=27272a" alt="Version 2.3.0" /></a>
  <img src="https://img.shields.io/badge/node-%3E%3D24.0.0-18181b?style=flat&labelColor=27272a" alt="Node.js >=24" />
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-18181b?style=flat&labelColor=27272a" alt="MIT License" /></a>
  <a href="https://github.com/mocasus/relay-hub/stargazers"><img src="https://img.shields.io/github/stars/mocasus/relay-hub?style=flat&labelColor=27272a&color=18181b" alt="GitHub Stars" /></a>
  <a href="https://trakteer.id/mocasus/tip"><img src="https://img.shields.io/badge/support-Trakteer-18181b?style=flat&labelColor=27272a" alt="Support on Trakteer" /></a>
</p>

[Quick Start](#quick-start) · [Terminal TUI & CLI](#terminal-tui--cli) · [Platforms](#supported-platforms) · [Features](#key-features) · [Screenshots](#screenshots) · [Configuration](#configuration) · [Support](#support)

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="./docs/screenshots/overview-light.png">
    <img src="./docs/screenshots/overview-dark.png" alt="RelayHub Overview — True-Black Minimal Dashboard" width="100%" />
  </picture>
</p>

---

## Quick Start

### Local (No Docker, No `.env` Needed)

Requires **Node.js 24+**.

```bash
git clone https://github.com/mocasus/relay-hub.git
cd relay-hub
npm install
npm run build
npm start
```

No `.env` file is required—RelayHub starts with built-in defaults (`localhost:3001`, SQLite in `./data`, embedded WhatsApp Baileys). Pair WhatsApp QR, paste X Cookies, and set optional Proxy or Dashboard Password live inside **Settings** once running.

`npm start` opens an interactive launcher where you pick how to run RelayHub:

| Key | Mode | Best For |
| :--- | :--- | :--- |
| `1` | **CLI Split Ops Console TUI** | Managing everything from the terminal (Smart Attach or embedded engine) |
| `2` | **Web GUI (Browser)** | Full dashboard at `http://localhost:3001` |
| `3` | **Web GUI + CLI TUI** | Running browser and terminal console side by side |
| `4` | **Headless Server** | Engine + REST/SSE API only, low RAM for VPS |
| `5` | **Background Daemon** | Runs detached in the background; stays active after closing the terminal |

You can also skip the menu and start a mode directly:

```bash
npm run gui               # Web GUI at http://localhost:3001
npm run cli               # Split Ops Console TUI
npm run daemon -- start   # Start background daemon (logs to data/daemon.log)
npm run daemon -- status  # Inspect PID, URL, mode, and uptime
npm run daemon -- stop    # Stop background daemon
```

For hot-reloading during development, run `npm run dev` (Web GUI at `http://localhost:5173`) or `npm run dev:cli` (TUI via `tsx`).

### Android Smartphone as a 24/7 Server (Termux — No Root)

An old Android phone works well as a low-power 24/7 RelayHub host using [Termux (F-Droid)](https://f-droid.org/packages/com.termux/). No Docker or `.env` needed.

```bash
pkg update && pkg upgrade -y
pkg install nodejs git -y
termux-wake-lock          # Keeps CPU awake while the screen is off

git clone https://github.com/mocasus/relay-hub.git
cd relay-hub
npm install
npm run build
npm run daemon -- start   # Runs in the background on port 3001
```

- **Auto-Detect IP & Auto-Copy**: Starting `npm run gui` or `npm run daemon -- start` automatically detects your phone's Wi-Fi / Tailscale IP (`http://<phone-ip>:3001`) and copies it straight to the clipboard (via `termux-clipboard-set` or Termux OSC 52) — just paste it into your browser.
- **Keep Alive**: Disable Android Battery Optimization for Termux so the OS does not kill the daemon.
- **Image Watermarks**: `sharp` is optional. RelayHub installs and delivers photos normally without it; run `pkg install libvips` before `npm install` only if you want on-device photo watermarking.

### Docker Compose + WAHA (VPS)

```bash
git clone https://github.com/mocasus/relay-hub.git
cd relay-hub
cp .env.example .env
# Set a strong WAHA_API_KEY in .env before starting
docker compose up -d --build
```

The dashboard listens on `http://<server-ip>:3001` connected to the bundled `waha` container. SQLite data persists in `./data`, and WhatsApp sessions persist in the `waha_sessions` volume.

---

## Terminal TUI & CLI

RelayHub ships with a double-buffered **Split Ops Console TUI** and scriptable subcommands that share full feature parity with the Web GUI.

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

- **Smart Attach & Daemon Friendly**: Opening the TUI attaches to any running local, daemon, or remote server (`--url`, `--token`, `-w`). Pressing `q` exits the TUI without stopping a running daemon.
- **Keyboard & Mouse**: Navigate with `1–8`, `Tab`, `j/k`, `/`, `Ctrl+K` (command palette), `w` (workspaces), `m` (relay mode), `p` (privacy mask), `F` (SSE stream filter: `ALL` / `DEL` / `ERR` / `WA`), `L` (resize/hide stream), and `Ctrl+L` (full screen repaint), or click/scroll directly with the mouse.
- **Inline Multi-Line Editor**: Press `e` in **Queue** or **Compose** to edit multi-line captions inside the TUI with line numbers, character counters (`Discord /2000`, `WA/TG /4096`), multi-line paste, and `Ctrl+S` save. Press `E` to open your external `$EDITOR`.

### Optional Global Command (`relayhub`)

Run `scripts/install-global.sh` once to use `relayhub` from any directory. It builds when `dist/cli/index.js` is missing, installs into npm's global prefix (or relocates the prefix to `~/.npm-global` if that one is root-owned), and falls back to `~/.local/bin/relayhub` if npm global linking isn't possible. Every subcommand supports `--json` and respects `NO_COLOR`.

```bash
bash scripts/install-global.sh          # build + install (idempotent)
bash scripts/install-global.sh --uninstall
```

Equivalent manual steps:

```bash
npm run build
npm link
```

If `npm link` fails with `EACCES` (typical when npm's global prefix is owned by root), use the script or run `npm config set prefix ~/.npm-global` and add `~/.npm-global/bin` to your `PATH`.

| Command | Action |
| :--- | :--- |
| `relayhub` | Open Split Ops Console TUI |
| `relayhub launch` | Open interactive mode launcher |
| `relayhub daemon start\|stop\|restart\|status\|logs` | Manage the persistent background daemon |
| `relayhub status` | Print WhatsApp, X auth, pipeline, and queue summary |
| `relayhub wa qr` | Render WhatsApp pairing QR directly in the terminal |
| `relayhub queue approve-all` | Approve all pending curation drafts |
| `relayhub compose --text "..." --dest <id>` | Send or schedule a broadcast (supports `--file`) |
| `relayhub logs` | Stream live server SSE events |

---

## Supported Platforms

### Sources (10)

| Platform | Adapter | Ingestion |
| :--- | :--- | :--- |
| <img src="./docs/icons/x.svg" width="18" height="18" align="absmiddle" alt="" /> &nbsp;**X (Twitter)** | `x` | `rettiwt-api` with 1-paste Cookie parser (JSON, cURL, raw header, Base64), bulk import (up to 100), staggered polling, retry + `fetch` fallback, and Auto-Thread stitching |
| <img src="./docs/icons/youtube.svg" width="18" height="18" align="absmiddle" alt="" /> &nbsp;**YouTube** | `youtube` | Channel Atom Feed (`@handle`, URL, or `UC...` ID — no API key) |
| <img src="./docs/icons/telegram.svg" width="18" height="18" align="absmiddle" alt="" /> &nbsp;**Telegram Public** | `telegram-public` | Public channel web preview (`t.me/s/...`) without a Bot Token |
| <img src="./docs/icons/bluesky.svg" width="18" height="18" align="absmiddle" alt="" /> &nbsp;**Bluesky** | `bluesky` | Public ATProto feed API |
| <img src="./docs/icons/instagram.svg" width="18" height="18" align="absmiddle" alt="" /> &nbsp;**Instagram** | `instagram` | Public profile fetch with optional `sessionid` cookie or RSS bridge |
| <img src="./docs/icons/tiktok.svg" width="18" height="18" align="absmiddle" alt="" /> &nbsp;**TikTok** | `tiktok` | Public profile embed with automatic no-watermark MP4 video & slideshow delivery (optional RSS bridge) |
| <img src="./docs/icons/threads.svg" width="18" height="18" align="absmiddle" alt="" /> &nbsp;**Threads** | `threads` | Public profile fetch with optional RSS bridge |
| <img src="./docs/icons/github.svg" width="18" height="18" align="absmiddle" alt="" /> &nbsp;**GitHub Releases** | `github-releases` | GitHub Releases API with automatic Atom Feed fallback (`owner/repo`) |
| <img src="./docs/icons/rss.svg" width="18" height="18" align="absmiddle" alt="" /> &nbsp;**RSS / Atom** | `rss` | Standard RSS 2.0 and Atom feeds, including third-party bridges |
| <img src="./docs/icons/webhook.svg" width="18" height="18" align="absmiddle" alt="" /> &nbsp;**Inbound Webhook** | `webhook` | Tokenized `POST /api/webhooks/in/:sourceId` for n8n, Make, Zapier, or custom scripts |

### Destinations (5)

| Platform | Adapter | Capabilities |
| :--- | :--- | :--- |
| <img src="./docs/icons/whatsapp.svg" width="18" height="18" align="absmiddle" alt="" /> &nbsp;**WhatsApp Channels** | `whatsapp-channel` | `@newsletter` publishing via Baileys or WAHA, `OWNER`/`ADMIN` auto-discovery, invite resolver |
| <img src="./docs/icons/whatsapp.svg" width="18" height="18" align="absmiddle" alt="" /> &nbsp;**WhatsApp Groups** | `whatsapp-group` | `@g.us` publishing with 1-click group scan from any linked account |
| <img src="./docs/icons/telegram.svg" width="18" height="18" align="absmiddle" alt="" /> &nbsp;**Telegram** | `telegram` | Bot API text, multi-photo/video `sendMediaGroup`, and MP4 video delivery |
| <img src="./docs/icons/discord.svg" width="18" height="18" align="absmiddle" alt="" /> &nbsp;**Discord** | `discord` | Webhook embeds, photo attachments, and multipart MP4 video uploads (`<= 10 MB` with thumbnail fallback) |
| <img src="./docs/icons/webhook.svg" width="18" height="18" align="absmiddle" alt="" /> &nbsp;**Outbound Webhook** | `webhook-out` | Structured JSON `POST` payload with optional secret header |

---

## Pipeline Architecture

```text
  Sources (X · YouTube · Telegram · Bluesky · IG · TikTok · Threads · GitHub · RSS · Webhook)
         │  workspace-scoped polling + baseline seed + per-source exponential auto-backoff
         ▼
    Route Engine   ──▶  Multi-Source × Multi-Destination Fan-Out + Auto-Thread X combiner
         │              Cross-Source Auto-Dedup + HTML entity decoding + Quiet Hours
         ▼
   Media & Queue   ──▶  Per-Workspace Relay Mode (Autopilot · Kurasi · Standby)
         │              Local Upload Library + Sharp Watermark (Text / PNG Logo / Per-Dest Override)
         ▼
   Destinations    ──▶  Multi-Account WhatsApp (Channels & Groups) · Telegram · Discord · Webhook Out
```

---

## Key Features

### Multi-Workspace & WhatsApp Pool
Isolate Sources, Destinations, Routes, Queue, Compose, Analytics, Relay Mode (`Autopilot`, `Kurasi`, `Standby`), and default Watermark per brand from the **Workspace Switcher**. Link multiple WhatsApp numbers in isolated sessions (`data/baileys-auth-<id>`) while sharing global X cookies.

### Smart Routing, Source Discovery & Curation
- **Source Catalog & Smart Discovery**: Browse curated topic clusters and search live X, Bluesky, and GitHub Releases accounts right inside **Sources → Smart Add**, adding validated sources in one click.
- **Batch Fan-Out**: Map multiple sources to multiple destinations in one step (`POST /api/routes/batch`) with custom templates, keyword/regex/media filters, URL & `RT @user:` stripping, find-and-replace rules, and overnight Quiet Hours.
- **Anti-Double-Post**: Fingerprints normalized text (SHA-256), canonical URLs, first-line titles, media keys, and near-duplicate text similarity (containment ≥85%) across a configurable `1–168h` window (default `48h`) so mirrored stories never publish twice to the same destination; skipped deliveries show the reason (source + URL/judul/teks/media/isi mirip) in Queue.
- **Automatic TikTok MP4 Video & Slideshow Relaying**: Resolves TikTok profile videos just-in-time via regional TikTok embed CDN (with session cookies, per-author cache, and 3x transient retry) plus TikWM fallback for photo slideshows, delivering clean MP4 buffers to WhatsApp, Telegram, and Discord—and streaming `206 Partial Content` playback inside the Preview Drawer.
- **Rich Preview Curator**: Inspect recent posts with proxied images and streaming video playback, see `Posted` / `Unposted` status, edit captions inline, and publish selectively.

### X Account Bulk Tweet Cleaner (Pin-Protected)
- **Selective Bulk Deletion (`Settings → Zona Bahaya`)**: Clean posts on your active X Cookie account while strictly protecting **pinned tweets** (`pinnedTweets`).
- **Granular Filters & Cherry-Pick**: Defaults safely to **Original Tweets Only** (keeping Replies & Reposts untouched unless enabled), with quick presets, independent toggles (`Tweet Asli`, `Replies`, `Repost`), age threshold (`> 7–365d`), high-likes protection, media filter, keyword protect/include lists, per-tweet **Lindungi** / **Pilih Manual** selection, server-enforced `HAPUS @username` confirmation, anti-ban pacing, and instant cancellation.

### Compose Studio, Local Media & Watermarking
- **Local Uploads (`data/uploads/`)**: Drag-and-drop photos (up to 15 MB) and MP4 videos (up to 50 MB) directly in Compose. Media ships as native buffers with no external file host.
- **Recurring Broadcasts**: Built-in and custom templates, formatting shortcuts (`*Bold*`, `_Italic_`, `~Strike~`, `` `Mono` ``), per-platform character gauges, and recurring schedules (`4h`, `6h`, `12h`, `24h`) in SQLite.
- **Sharp Watermark Studio**: Composite text, transparent PNG logos, or both with 6 font families, 4 presets, 6 positions, live preview, and per-destination overrides (`Inherit`, `Custom`, `Off`).

### Reliability, Alerts & Privacy
- **Auto-Alerts & Backoff**: Per-source exponential auto-backoff (`5m` → `30m`) on repeated polling failures, plus cooldown-throttled webhook alerts (`alertWebhookUrl`) for permanent delivery failures, expired X cookies (`401`/`403`), and WhatsApp phone logouts.
- **Privacy & Themes**: True-Black Dark and WCAG AAA Light themes, 5 accent palettes, Compact/Comfortable density, Telegram-style privacy blur, Auto-Blur on tab switch, optional `DASHBOARD_PASSWORD` protection, and `375px` mobile layout.

---

## Screenshots

<table>
  <tr>
    <td width="50%">
      <strong>Compose Studio & Scheduler</strong><br />
      <img src="./docs/screenshots/compose-dark.png" alt="RelayHub Compose Studio" width="100%" />
    </td>
    <td width="50%">
      <strong>Destinations & WA Auto-Discovery</strong><br />
      <img src="./docs/screenshots/destinations-dark.png" alt="RelayHub Destinations" width="100%" />
    </td>
  </tr>
  <tr>
    <td width="50%">
      <strong>Multi-Source × Multi-Destination Routes</strong><br />
      <img src="./docs/screenshots/routes-dark.png" alt="RelayHub Routes" width="100%" />
    </td>
    <td width="50%">
      <strong>7-Day Delivery Analytics</strong><br />
      <img src="./docs/screenshots/analytics-dark.png" alt="RelayHub 7-Day Analytics" width="100%" />
    </td>
  </tr>
</table>

<p align="center">
  <strong>Watermark Studio & Runtime Settings</strong><br />
  <img src="./docs/screenshots/settings-dark.png" alt="RelayHub Watermark Studio & Settings" width="100%" />
</p>

---

## Configuration

### First-Time Setup

Run the 1-click setup panel on **Overview**, or configure each step manually:

1. **Pair WhatsApp**: Open **Overview → Hubungkan via QR** (or run `relayhub wa qr`) and scan from WhatsApp *Linked Devices*.
2. **Add X Cookies**: Sign in to `x.com` on a secondary account, copy cookies with **Cookie-Editor (Export JSON)** or DevTools **Copy as cURL**, paste into **Settings → Cookie X**, and click **Simpan & Tes Cookie**.
3. **Connect Routes**: Auto-import owned/admin WhatsApp Channels or Groups in **Destinations**, add your **Sources**, and link them in **Routes**.

### WhatsApp Driver Comparison

| Feature | Baileys Embedded (`WA_DRIVER=baileys`) | WAHA (`WA_DRIVER=waha`) |
| :--- | :--- | :--- |
| Requires Docker | No | Yes (bundled in `docker-compose.yml`) |
| Channel & group discovery | Supported (MEX GraphQL + group metadata) | Supported (REST API) |
| Invite link resolver | Supported | Supported |
| Multi-account pool | Supported (`data/baileys-auth-<id>`) | Session-based |
| Best fit | Local machine / quick setup | Production VPS |

<details>
<summary><strong>Route Templates & Filter Reference</strong></summary>

Available template variables:

| Variable | Description |
| :--- | :--- |
| `{{text}}` | Post text after `stripUrls`, hashtag handling (`hashtagMode`; legacy `stripHashtags` compat), `stripRtPrefix`, HTML entity decoding, and `replaceRules` |
| `{{authorName}}` | Display name of the author or feed title |
| `{{authorHandle}}` | Author handle (`username` on X, channel/feed identifier elsewhere) |
| `{{url}}` | Direct link to the original post |
| `{{publishedAt}}` | ISO-8601 publication timestamp |

Per-route filter and transform options:

- **Post Types**: `skipReplies`, `skipReposts`, `skipQuotes`, `combineThreads`
- **Media**: `mediaOnly`, `mediaTypes` (`all` | `image` | `video`)
- **Text Bounds**: `minTextLength`, `maxTextLength`
- **Keywords & Regex**: `includeKeywords`, `excludeKeywords`, `regexInclude`, `regexExclude`
- **Text Transforms**: `stripUrls`, `hashtagMode` (`keep` \| `remove` \| `unhash`, plus `hashtagAllowlist`; legacy `stripHashtags: true` resolves to `remove`), `stripRtPrefix`, `replaceRules` (`find => replace` pairs)
- **Quiet Hours**: `quietHoursStart` – `quietHoursEnd` (`HH:MM`, supports overnight ranges such as `23:00` → `06:00`)
- **Digest Mode (anti-flood)**: `digestWindowMin` (`0` = off), `digestMaxItems` (default `10`), `digestHeader` (default `📰 {{count}} update terbaru`). When `digestWindowMin > 0`, queued items are collected per route+destination and delivered as a single numbered digest once the window elapses or the item cap is reached.

</details>

<details>
<summary><strong>Environment Variables</strong></summary>

Runtime settings can also be edited live from **Settings** (persisted in SQLite, overriding `.env` defaults).

| Variable | Default | Description |
| :--- | :--- | :--- |
| `PORT` | `3001` | HTTP server and dashboard port |
| `DATA_DIR` | `./data` | Directory for `relayhub.db`, uploads, daemon logs, and Baileys auth |
| `WA_DRIVER` | `baileys` | WhatsApp transport driver (`baileys` or `waha`) |
| `WAHA_BASE_URL` | `http://localhost:3000` | WAHA server base URL (`http://waha:3000` in Compose) |
| `WAHA_API_KEY` | `change-this-secret-key` | Shared API key for WAHA authentication |
| `WAHA_SESSION` | `default` | WAHA session name |
| `X_COOKIE_AUTH_TOKEN` | _(empty)_ | Browser `auth_token` cookie for authenticated X reads |
| `X_COOKIE_CT0` | _(empty)_ | Browser `ct0` CSRF cookie paired with `auth_token` |
| `X_PROXY_URL` | _(empty)_ | Optional HTTP/HTTPS/SOCKS proxy URL for X polling |
| `DASHBOARD_PASSWORD` | _(empty)_ | Optional password to lock the dashboard and API (`HttpOnly` cookie / Bearer token) |
| `MIN_SEND_DELAY_MS` | `15000` | Minimum anti-spam gap (ms) + random jitter per destination (override per destination via `config.minSendDelayMs`) |
| `BACKUP_INTERVAL_HOURS` | `24` | Interval for automatic SQLite backups (`0` disables the scheduler) |
| `BACKUP_KEEP` | `7` | How many backup snapshots to retain under `data/backups/` |

</details>

<details>
<summary><strong>Project Structure & Verification Scripts</strong></summary>

```text
src/
├── shared/
│   ├── types.ts             # Shared API & domain contracts
│   ├── x-cookie.ts          # Multi-format X cookie parser (JSON/cURL/header/Base64)
│   └── html-entities.ts     # HTML entity decoding across adapters & delivery worker
├── cli/
│   ├── index.ts             # `relayhub` binary entry point
│   ├── launcher.ts          # Interactive mode selector (`npm start`)
│   ├── daemon.ts            # Detached background daemon manager (`start/stop/status/logs`)
│   ├── runtime.ts           # Smart Attach + single-owner embedded engine
│   ├── commands/            # Non-interactive scriptable subcommands (`--json`)
│   └── tui/                 # Double-buffered Split Ops Console TUI, inline editor & 8 views
└── server/
    ├── index.ts             # Express bootstrap, auto-resume & graceful shutdown
    ├── db/                  # Node 24 SQLite schema, migrations & repositories
    ├── api/routes.ts        # REST API, media-proxy streaming, catalog, X cleaner & SSE (/api/events)
    ├── catalog/             # Curated topic clusters & smart source discovery helpers
    ├── engine/              # Poller, Worker, Scheduler, Alerts, Dedup, Watermark, TikTok Media & X Cleaner
    └── adapters/
        ├── sources/         # X, YouTube, Telegram, Bluesky, IG, TikTok, Threads, GitHub, RSS, Webhook
        └── destinations/    # WhatsApp Channels & Groups (Baileys/WAHA), Telegram, Discord, Webhook Out
web/                         # React 19 + Vite + Tailwind CSS v4 (Dark/Light)
docs/icons/                  # Platform brand SVGs used in README
docs/screenshots/            # Dashboard captures used in README
tests/                       # Vitest unit, CLI/TUI, daemon, engine, and API tests
```

```bash
npm run typecheck   # Type-check server, CLI, and web TypeScript configs
npm test            # Run Vitest suite
npm run build       # Build server/CLI (tsc) and web bundle (vite)
```

</details>

See [CHANGELOG.md](./CHANGELOG.md) for the full release history (`v1.0.0` – `v2.3.0`).

---

## Operational Notes

- Unofficial X scraping and WhatsApp Web automation carry platform rate-limit and account-restriction risks. Use a dedicated secondary X account for cookies and keep `MIN_SEND_DELAY_MS` conservative.
- RelayHub is designed for trusted local or private network deployments. If exposing port `3001` on a VPS, enable `DASHBOARD_PASSWORD` and place it behind a reverse proxy (Caddy, Nginx, or Tailscale).

---

## Support

RelayHub is free and open-source under the MIT License. If it saves you time running WhatsApp Channels, Telegram, or Discord automation, you can support ongoing maintenance:

<p align="left">
  <a href="https://trakteer.id/mocasus/tip" target="_blank" rel="noreferrer">
    <img src="./docs/icons/trakteer-btn.png" alt="Dukung @mocasus di Trakteer" height="40" />
  </a>
</p>

- <img src="./web/public/trakteer-icon.png" width="16" height="16" align="absmiddle" alt="" /> &nbsp;**Trakteer** — [trakteer.id/mocasus/tip](https://trakteer.id/mocasus/tip) *(QRIS, GoPay, OVO, DANA, ShopeePay, Bank Transfer)*
- <img src="./docs/icons/github.svg" width="16" height="16" align="absmiddle" alt="" /> &nbsp;**GitHub** — Star [mocasus/relay-hub](https://github.com/mocasus/relay-hub)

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
