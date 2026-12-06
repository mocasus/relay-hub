<p align="left">
  <img src="./web/public/favicon.svg" alt="RelayHub" width="44" height="44" />
</p>

# RelayHub

Self-hosted multi-platform auto-post hub that monitors X (Twitter) accounts and RSS/Atom feeds, filters and transforms incoming posts, and publishes text, photos, and MP4 videos to WhatsApp Channels (`@newsletter`), Telegram Channels, and Discord Webhooks.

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
  Sources (X single/bulk · RSS/Atom)
         │  poll + baseline seed (no backfill spam)
         ▼
   Route Engine   ──▶  Filters (replies, reposts, quotes, media type, length, keywords, regex)
         │              Transforms (strip URLs, find & replace, custom caption template)
         │              Quiet Hours scheduling (e.g. 23:00–06:00)
         ▼
   SQLite Queue   ──▶  Global Relay Mode: Autopilot · Review (Draft) · Standby (Paused)
         │              Exponential retry backoff (30s → 2m → 10m → 30m) + jitter delay
         ▼
  Destinations    ──▶  WhatsApp Channel (Baileys / WAHA) · Telegram · Discord
```

---

## Highlights

- **Unofficial X (Twitter) Polling + 1-Paste Cookie Setup**: Monitors timelines, images, and MP4 videos (capped at 2.5 Mbps for WhatsApp compatibility) via `rettiwt-api`. Paste a **Cookie-Editor JSON export**, **DevTools Copy as cURL**, raw `Cookie:` header, or Base64 Rettiwt key into one field—RelayHub automatically extracts `auth_token` and `ct0`.
- **Bulk X Account Import**: Import up to 100 X handles or profile URLs in one batch (`POST /api/sources/bulk`) with staggered baseline seeding and optional 1-click auto-routing to a destination channel.
- **Dual WhatsApp Drivers + Channel Auto-Discovery**:
  - **Baileys Embedded (`@whiskeysockets/baileys`)** — zero-Docker local driver with live WA Web version negotiation, automatic owned/admin `@newsletter` discovery (`xwa2_newsletter_subscribed`), invite link resolution, and custom linked-device label (`Relayhub mocasus`).
  - **WAHA (`devlikeapro/waha`)** — HTTP driver bundled in `docker-compose.yml` for production VPS stability.
- **Navbar Sliding Mode Switcher & Dark/Light Theme**: Switch instantly from the top bar between **Autopilot** (auto-publish), **Kurasi** (global draft review queue), and **Standby** (pause polling & worker without disabling routes), plus **True-Black Dark** and **Clean Light** themes.
- **One-Click Setup (`Persiapan 1-Klik`)**: Guided 3-step interactive setup panel right on Overview with 1-click WhatsApp QR pairing, automatic WA Channel import, 1-paste X Cookie drawer, and 1-click full pipeline creation (Source + Destination + Route).
- **Telegram-Style Privacy Blur**: Toggle sensitive data masking from the top bar or Connections panel to blur WhatsApp phone numbers, session details, and `@newsletter` JIDs with an animated frosted shimmer overlay (click any individual masked item to peek temporarily).
- **Complex Route Rules & Visual Pipeline Cards**: Filter by replies, reposts, quotes, media type (`image` / `video`), min/max text length, allow/block keywords, regex include/exclude, **Quiet Hours** overnight scheduling, URL stripping, and multi-line **Find & Replace** rules, with live channel bubble previews, 1-click route cloning, and tactile toggle switches.
- **Live Diagnostics (`/api/diagnostics`)**: Real-time visibility into Node runtime, WhatsApp session state, X cookie format validation, and active source errors.

<p align="center">
  <img src="./docs/screenshots/routes-dark.png" alt="RelayHub Routes & Complex Filtering Rules" width="100%" />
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

1. **Pair WhatsApp (`Overview` → `Hubungkan via QR`)**: Link your phone via *Perangkat Tertaut*. In Baileys mode, RelayHub identifies itself as a Desktop device named **`Relayhub mocasus`** (a 1-click copy helper is included in the QR modal for WhatsApp Business's optional device-nickname screen).
2. **Paste X Cookies (`Overview` → `Tempel Cookie X` or `Settings`)**: Log in to `x.com` on a secondary account, copy cookies with **Cookie-Editor (Export JSON)** or DevTools **Copy as cURL**, paste into the single box, and click **Simpan & Tes Cookie**.
3. **Add Destinations & Routes (`Setup 1-Klik` / `Destinations` / `Sources`)**: Auto-import owned/admin WhatsApp Channels in 1 click, or run **Setup Jalur Auto-Post (1-Klik)** to create Sources, Destination, and Routes in one step. Telegram Bot and Discord Webhook are also supported.

See [CHANGELOG.md](./CHANGELOG.md) for the complete version history and feature breakdown (`v1.0.0` – `v1.2.0`).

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
