# RelayHub

Self-hosted auto-post hub that monitors X (Twitter) accounts and RSS/Atom feeds, filters and formats incoming posts, and publishes text, photos, and MP4 videos to WhatsApp Channels (`@newsletter`), Telegram Channels, and Discord Webhooks.

Built on Node.js 24's built-in SQLite (`node:sqlite`), Express, and React—no external PostgreSQL or Redis server required.

```text
  Sources (X / RSS)
         │  poll + baseline seed (no backfill spam)
         ▼
   Route Pipeline  ──▶  Filters (replies, reposts, media-only, keywords)
         │               Template renderer ({{text}}, {{authorHandle}}, {{url}})
         ▼
   SQLite Queue    ──▶  Auto-publish or Draft approval
         │               Retry backoff (30s → 2m → 10m → 30m) + jitter delay
         ▼
  Destinations     ──▶  WhatsApp Channel (WAHA / Baileys) · Telegram · Discord
```

---

## Capabilities

- **Unofficial X (Twitter) Polling**: Fetches timelines, images, and optimal-bitrate MP4 videos (capped at 2.5 Mbps for WhatsApp compatibility) via `rettiwt-api` using browser session cookies (`auth_token` + `ct0`) or Guest Mode.
- **RSS / Atom Feeds**: Parses standard RSS 2.0 and Atom feeds with HTML stripping and media enclosure support.
- **Dual WhatsApp Drivers**:
  - **WAHA (`devlikeapro/waha`)** over HTTP via Docker Compose — recommended for VPS deployments, reliable photo/video uploads to `@newsletter`, and automatic discovery of owned channels.
  - **Baileys Embedded (`@whiskeysockets/baileys`)** — runs directly inside the Node.js process with no Docker dependency for fast local testing.
- **Baseline Seeding**: Adding a new source marks existing timeline items as seen on the first poll so old posts are never flooded to your channels.
- **Per-Route Filtering & Approval**: Configure reply/repost filtering, media-only mode, keyword allow/block lists, custom post templates, and either instant auto-publish or manual draft approval.
- **Real-Time Web Dashboard**: Manage sources, destinations, routes, QR pairing, delivery queue, retries, and settings with live Server-Sent Events (`/api/events`) updates.

---

## Quick Start

### Option A: Local Development (No Docker)

Requires **Node.js 24+**.

```bash
git clone https://github.com/mocasus/relay-hub.git
cd relay-hub
cp .env.example .env
npm install
npm run dev
```

Open `http://localhost:5173` in development, or build and serve everything from port `3001`:

```bash
npm run build
npm start
```

### Option B: Docker Compose with WAHA (Recommended for VPS)

```bash
git clone https://github.com/mocasus/relay-hub.git
cd relay-hub
cp .env.example .env
# Set a strong WAHA_API_KEY in .env before starting
docker compose up -d --build
```

The dashboard runs on `http://<server-ip>:3001` and connects automatically to the bundled `waha` container. Persistent SQLite data is stored in `./data`, and WhatsApp sessions persist in the `waha_sessions` Docker volume.

---

## First-Time Setup in the Dashboard

1. **Configure WhatsApp Driver (`Settings`)**: Keep `baileys` for local no-Docker usage, or select `waha` when running with Docker Compose.
2. **Add X Session Cookies (`Settings`, optional but recommended)**: Paste `auth_token` and `ct0` from a secondary X browser session for stable timeline reads, then click the X connectivity test.
3. **Pair WhatsApp (`Overview`)**: Click **Connect / Scan QR** and link via WhatsApp on your phone.
4. **Add Sources, Destinations & Routes**:
   - Create an X (`@username`) or RSS/Atom source.
   - Add a WhatsApp Channel (via auto-discovery on WAHA or by pasting a channel invite URL / `@newsletter` JID), Telegram Bot + Chat ID, or Discord Webhook.
   - Create a route connecting the source and destination with your preferred template and filters.

---

## WhatsApp Driver Comparison

| Feature | WAHA (`WA_DRIVER=waha`) | Baileys Embedded (`WA_DRIVER=baileys`) |
| :--- | :--- | :--- |
| Requires Docker | Yes (bundled in `docker-compose.yml`) | No |
| Channel auto-discovery (`OWNER` / `ADMIN`) | Supported | Manual invite link or `@newsletter` JID |
| Multi-image & video uploads | High reliability | Supported (falls back to text + source URL on media error) |
| Recommended environment | Production / VPS | Local laptop / quick testing |

---

## Route Templates & Filters

Every route supports custom message templates using the following placeholders:

| Variable | Description |
| :--- | :--- |
| `{{text}}` | Post body text (trailing `t.co` media links stripped on X posts with media) |
| `{{authorName}}` | Display name of the author or feed title |
| `{{authorHandle}}` | Author handle (`username` on X, channel title on RSS) |
| `{{url}}` | Direct link to the original post |
| `{{publishedAt}}` | ISO-8601 publication timestamp |

Available per-route filters:
- `skipReplies` (default: `true`)
- `skipReposts` (default: `true`)
- `mediaOnly` (default: `false`)
- `includeKeywords` (post must match at least one keyword if non-empty)
- `excludeKeywords` (post is skipped if it contains any blocked keyword)

---

## Environment Variables

All runtime settings can also be edited live from the **Settings** tab (stored in SQLite and taking precedence over `.env` defaults).

| Variable | Default | Description |
| :--- | :--- | :--- |
| `PORT` | `3001` | HTTP server and production UI port |
| `DATA_DIR` | `./data` | Directory for `relayhub.db` and local Baileys auth files |
| `WA_DRIVER` | `baileys` | WhatsApp transport driver (`baileys` or `waha`) |
| `WAHA_BASE_URL` | `http://localhost:3000` | WAHA server base URL (automatically `http://waha:3000` in Compose) |
| `WAHA_API_KEY` | `change-this-secret-key` | Shared API key for WAHA authentication |
| `WAHA_SESSION` | `default` | WAHA session name |
| `X_COOKIE_AUTH_TOKEN` | _(empty)_ | Browser `auth_token` cookie for authenticated X timeline reads |
| `X_COOKIE_CT0` | _(empty)_ | Browser `ct0` CSRF cookie paired with `auth_token` |
| `MIN_SEND_DELAY_MS` | `15000` | Minimum anti-spam gap (ms) plus random jitter (0–5s) between WhatsApp sends to the same channel |

---

## Extending with New Platforms

Adapters are decoupled behind two small interfaces:

- **Add a Source** (e.g. Instagram, YouTube, Threads): implement `SourceAdapter` in `src/server/adapters/sources/` and register it in `src/server/adapters/sources/registry.ts`.
- **Add a Destination** (e.g. Slack, Mastodon, WhatsApp Group): implement `DestinationAdapter` in `src/server/adapters/destinations/` and register it in `src/server/adapters/destinations/registry.ts`.

---

## Project Structure

```text
src/
├── shared/types.ts                  # Shared API and domain contracts
└── server/
    ├── index.ts                     # Express server bootstrap & graceful shutdown
    ├── config.ts                    # Environment configuration loader
    ├── db/                          # Node 24 SQLite schema & repository layer
    ├── api/routes.ts                # REST API + SSE (/api/events)
    ├── engine/                      # SourcePoller, DeliveryWorker, filters, templates
    └── adapters/
        ├── sources/                 # X (rettiwt-api), RSS/Atom
        └── destinations/            # WhatsApp (WAHA & Baileys), Telegram, Discord
web/                                 # React 19 + Vite + Tailwind CSS v4 dashboard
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

- Unofficial X scraping and WhatsApp Web automation carry platform rate-limit and account-restriction risks. Use a dedicated secondary X account for cookies and keep `MIN_SEND_DELAY_MS` at a conservative interval.
- RelayHub is intended for trusted local or private network deployments; if exposing port `3001` publicly on a VPS, place it behind a reverse proxy with authentication (e.g. Caddy, Nginx, or Tailscale).

## License

[MIT](./LICENSE)
