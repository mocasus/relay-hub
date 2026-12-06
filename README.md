<p align="left">
  <img src="./web/public/favicon.svg" alt="RelayHub" width="44" height="44" />
</p>

# RelayHub

Self-hosted multi-platform auto-post hub (**v2.0**) with **Multi-Workspace** isolation, **Multi-Account WhatsApp Pool**, **Local Media Uploads & PNG Logo Watermarking**, monitoring **10 native source platforms** (**X**, **YouTube**, **Telegram Public**, **Bluesky**, **Instagram**, **TikTok**, **Threads**, **GitHub Releases**, **RSS/Bridge**, **Custom Inbound Webhooks**) and publishing to **5 native destinations** (**WhatsApp Channels**, **WhatsApp Groups**, **Telegram**, **Discord**, and **Custom Outbound Webhooks**).

Runs on Node.js 24's built-in SQLite (`node:sqlite`), Express, and React—zero PostgreSQL or Redis infrastructure required.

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
         │              Cross-Source Auto-Dedup + Clean RT-prefix stripping + Quiet Hours
         ▼
   Media & Queue  ──▶  Per-Workspace Relay Mode (Autopilot · Kurasi · Standby)
         │              Local Upload Library + Sharp Watermark (Text / PNG Logo / Per-Dest Override)
         ▼
  Destinations    ──▶  Multi-Account WhatsApp (Channels & Groups) · Telegram · Discord · Webhook Out
```

---

## Highlights

- **Unofficial X (Twitter) Polling + 1-Paste Cookie Setup**: Monitors timelines, images, and MP4 videos (capped at 2.5 Mbps for WhatsApp compatibility) via `rettiwt-api`. Paste a **Cookie-Editor JSON export**, **DevTools Copy as cURL**, raw `Cookie:` header, or Base64 Rettiwt key into one field—RelayHub automatically extracts `auth_token` and `ct0`.
- **Bulk X Account Import**: Import up to 100 X handles or profile URLs in one batch (`POST /api/sources/bulk`) with staggered baseline seeding and optional 1-click auto-routing to a destination channel.
- **Dual WhatsApp Drivers + Channel Auto-Discovery**:
  - **Baileys Embedded (`@whiskeysockets/baileys`)** — zero-Docker local driver with live WA Web version negotiation, automatic owned/admin `@newsletter` discovery (`xwa2_newsletter_subscribed`), invite link resolution, and custom linked-device label (`Relayhub mocasus`).
  - **WAHA (`devlikeapro/waha`)** — HTTP driver bundled in `docker-compose.yml` for production VPS stability.
- **Multi-Workspace & Multi-Account WhatsApp Pool (v2.0)**: Create isolated workspaces per brand/project via the sidebar **Workspace Switcher** (each with its own Sources, Destinations, Routes, Queue, Compose, Analytics, Relay Mode, and default Watermark, while sharing global X cookies). Link multiple WhatsApp numbers in the **WhatsApp Account Pool** (`baileys-auth-<id>`) and assign any WA account to any Channel or Group—with 100% zero-data-loss auto-migration from v1.x.
- **10 Native Sources × 5 Native Destinations**:
  - **Sources**: **X** (single/bulk + Auto-Thread), **YouTube Channels**, **Telegram Public Channels** (`t.me/s/...`), **Bluesky**, **Instagram** (public/bridge/session), **TikTok** (public/bridge), **Threads** (public/bridge), **GitHub Releases** (`owner/repo`), **RSS/Atom Bridges**, and **Custom Inbound Webhooks**.
  - **Destinations**: **WhatsApp Channels (`@newsletter`)**, **WhatsApp Groups (`@g.us`)** with 1-click group auto-discovery, **Telegram Channels**, **Discord Webhooks**, and **Custom Outbound Webhooks** (`POST` JSON + optional secret header for n8n/Make/Zapier).
- **Local Media Upload Library & PNG Logo Watermark Studio (`sharp`)**: Drag-and-drop local photos (up to 15 MB) and MP4 videos (up to 50 MB) directly in Compose (`data/uploads/`)—delivered as native buffers with zero external hosting needed. Composite **Text**, **Transparent PNG Logo**, or **Logo + Text** watermarks with 6 font families, 4 quick style presets, 6 positions, live Sharp preview, and **per-destination watermark overrides** (`Ikuti Default` / `Custom Khusus` / `Nonaktif`).
- **Cross-Source Auto-Detect Anti-Double-Post (`dedupEnabled`)**: Automatically fingerprints normalized caption text (SHA-256) and canonical URLs (stripping tracking parameters) across a configurable window (`1–168h`, default `48h`) so identical or mirrored posts from multiple accounts never double-post to the same channel.
- **Rich Media Preview Curator (`Sources → Pratinjau`)**: Inspect up to 12 latest posts with live proxied photos (lightbox zoom) and `<video>` playback, automatic `Sudah dipost` / `Belum dipost` status detection, inline caption editing, and 1-click single or multi-select batch publishing directly to any channel.
- **Compose Studio & Recurring Broadcast Scheduler (`Compose`)**: Start from 5 built-in broadcast templates or save your own reusable custom templates, format captions with a 1-click toolbar (`*Bold*`, `_Italic_`, `~Strike~`, `` `Mono` ``, bullets), attach photo/video media, switch live preview tabs across selected destinations with per-platform character limit gauges, reuse past broadcasts, or schedule recurring runs (every 4h / 6h / 12h / daily) persisted in SQLite.
- **Destinations Manager (`Destinations`)**: Summary counters across WhatsApp Channels, Telegram, and Discord, 1-click **Tambahkan Semua** for auto-discovered WA channels, platform filter tabs, instant search, inline **Edit** (`PATCH /api/destinations/:id`), copyable IDs, and live test sends.
- **7-Day Analytics & Polished Queue (`Analytics` / `Queue`)**: Track 7-day delivery trends, success rate %, top sources/destinations, interactive queue status filters, media thumbnails, and 1-click **Setujui Semua Draft** / **Ulangi Gagal** batch actions.
- **Display & Privacy Suite, Live GitHub Star Badge, Dynamic SVG Favicon & WCAG AAA Light Mode**: Switch between **Autopilot**, **Kurasi (Draft)**, and **Standby** from the fixed left sidebar or unified topbar pill—live-updating the browser tab SVG favicon—with a live cached GitHub Star button (`GET /api/github/stats`), **True-Black Dark**, **WCAG AAA Clean Light**, Telegram-style privacy blur, **Auto-Blur on Tab Switch**, **Compact / Comfortable Density**, **5 WCAG-calibrated Accent Themes** (`Emerald`, `Blue`, `Amber`, `Violet`, `Monochrome`), and full mobile (`375px`) responsiveness.
- **Full Settings Suite**: Configure anti-spam delay, random jitter, max retries, default poll interval, anti-duplicate window, log retention, failure alert webhooks (`alertWebhookUrl`), 1-click JSON config backup/restore (secrets auto-redacted), SQLite cleanup, and live diagnostics (`/api/diagnostics`).

<p align="center">
  <img src="./docs/screenshots/compose-dark.png" alt="RelayHub Compose — Templates, Formatting Toolbar & Multi-Channel Preview" width="100%" />
</p>

<p align="center">
  <img src="./docs/screenshots/destinations-dark.png" alt="RelayHub Destinations — Platform Summary, WA Auto-Discovery & Inline Edit" width="100%" />
</p>

<p align="center">
  <img src="./docs/screenshots/routes-dark.png" alt="RelayHub Routes — Multi-Destination Picker & Anti-Duplicate Rules" width="100%" />
</p>

<p align="center">
  <img src="./docs/screenshots/analytics-dark.png" alt="RelayHub 7-Day Analytics & Top Sources/Destinations" width="100%" />
</p>

<p align="center">
  <img src="./docs/screenshots/settings-dark.png" alt="RelayHub Auto Photo Watermark Studio & Settings" width="100%" />
</p>

---

## Quick Start

### Option A: Local Development (No Docker)

Requires **Node.js 24+**.

```bash
git clone https://github.com/mocasus/relay-hub.git
cd relay-hub
cp .env.example .env
npm install
npm run build
npm start
```

Open `http://localhost:3001` (or run `npm run dev` for hot-reloading Vite on `http://localhost:5173`).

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

Use the **Persiapan 1-Klik** panel directly on **Overview**, or follow the steps manually:

1. **Pair WhatsApp (`Overview` → `Hubungkan via QR`)**: Link your phone via *Perangkat Tertaut*. In Baileys mode, RelayHub sends `Chrome` (`Google Chrome (Relayhub mocasus)`); a 1-click copy helper is included in the QR modal for WhatsApp Business's phone-side device nickname screen.
2. **Paste X Cookies (`Overview` → `Tempel Cookie X` or `Settings`)**: Log in to `x.com` on a secondary account, copy cookies with **Cookie-Editor (Export JSON)** or DevTools **Copy as cURL**, paste into the single box, and click **Simpan & Tes Cookie**.
3. **Add Destinations & Routes (`Setup 1-Klik` / `Destinations` / `Sources`)**: Auto-import owned/admin WhatsApp Channels in 1 click, or run **Setup Jalur Auto-Post (1-Klik)** to create Sources, Destination, and Routes in one step. Telegram Bot and Discord Webhook are also supported.

See [CHANGELOG.md](./CHANGELOG.md) for the complete version history and feature breakdown (`v1.0.0` – `v1.4.0`).

---

## WhatsApp Driver Comparison

| Feature | Baileys Embedded (`WA_DRIVER=baileys`) | WAHA (`WA_DRIVER=waha`) |
| :--- | :--- | :--- |
| Requires Docker | No | Yes (bundled in `docker-compose.yml`) |
| Channel auto-discovery (`OWNER` / `ADMIN`) | Supported (MEX GraphQL) | Supported (REST API) |
| Invite link resolver | Supported | Supported |
| Linked device identity | `Relayhub mocasus` | Configured by WAHA session |
| Recommended environment | Local machine / quick setup | Production VPS |

---

## Route Templates & Advanced Rules

Available template variables:

| Variable | Description |
| :--- | :--- |
| `{{text}}` | Post text after `stripUrls` and `replaceRules` transforms |
| `{{authorName}}` | Display name of the author or feed title |
| `{{authorHandle}}` | Author handle (`username` on X, feed title on RSS) |
| `{{url}}` | Direct link to the original post |
| `{{publishedAt}}` | ISO-8601 publication timestamp |

Per-route filter and transform options:

- **Post Types**: `skipReplies`, `skipReposts`, `skipQuotes`
- **Media**: `mediaOnly`, `mediaTypes` (`all` | `image` | `video`)
- **Text Bounds**: `minTextLength`, `maxTextLength`
- **Keywords & Regex**: `includeKeywords`, `excludeKeywords`, `regexInclude`, `regexExclude`
- **Text Transforms**: `stripUrls`, `replaceRules` (`find => replace` pairs)
- **Quiet Hours**: `quietHoursStart` – `quietHoursEnd` (`HH:MM`, supports overnight windows such as `23:00` → `06:00` by deferring `next_attempt_at`)

---

## Environment Variables

Runtime settings can also be edited live from **Settings** (persisted in SQLite, overriding `.env` defaults).

| Variable | Default | Description |
| :--- | :--- | :--- |
| `PORT` | `3001` | HTTP server and production dashboard port |
| `DATA_DIR` | `./data` | Directory for `relayhub.db` and Baileys auth files |
| `WA_DRIVER` | `baileys` | WhatsApp transport driver (`baileys` or `waha`) |
| `WAHA_BASE_URL` | `http://localhost:3000` | WAHA server base URL (`http://waha:3000` in Compose) |
| `WAHA_API_KEY` | `change-this-secret-key` | Shared API key for WAHA authentication |
| `WAHA_SESSION` | `default` | WAHA session name |
| `X_COOKIE_AUTH_TOKEN` | _(empty)_ | Browser `auth_token` cookie for authenticated X reads |
| `X_COOKIE_CT0` | _(empty)_ | Browser `ct0` CSRF cookie paired with `auth_token` |
| `MIN_SEND_DELAY_MS` | `15000` | Minimum anti-spam gap (ms) + random jitter (0–5s) per channel |

---

## Project Structure

```text
src/
├── shared/
│   ├── types.ts                     # Shared API & domain contracts
│   └── x-cookie.ts                  # Multi-format X cookie parser (JSON/cURL/header/Base64)
└── server/
    ├── index.ts                     # Express bootstrap & graceful shutdown
    ├── db/                          # Node 24 SQLite schema & repository layer
    ├── api/routes.ts                # REST API, bulk import, diagnostics, SSE (/api/events)
    ├── engine/                      # SourcePoller, DeliveryWorker, complex filters, templates
    └── adapters/
        ├── sources/                 # X (rettiwt-api), RSS/Atom
        └── destinations/            # WhatsApp (Baileys & WAHA), Telegram, Discord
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
- RelayHub is intended for trusted local or private network deployments; if exposing port `3001` on a VPS, place it behind a reverse proxy with authentication (Caddy, Nginx, or Tailscale).

## License

[MIT](./LICENSE)
