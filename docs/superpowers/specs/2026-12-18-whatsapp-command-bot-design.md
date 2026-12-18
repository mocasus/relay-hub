# Design Spec: RelayHub WhatsApp Command Bot (All-in-One)

**Date:** 2026-12-18
**Status:** Approved
**Project:** `relay-hub` (`v2.3.0`)

---

## 1. Intent & Why

RelayHub already maintains a persistent local WhatsApp session (`@whiskeysockets/baileys` v6.7.16), media processing (`sharp` + `ffmpeg`), multi-platform content adapters (X, TikTok, Instagram, YouTube, RSS), SQLite persistence, and a Phone Lookup engine. Today, controlling RelayHub or using those tools requires opening a browser or terminal.

This feature turns RelayHub's existing local Baileys connection into an **All-in-One WhatsApp Command Bot** with a clean, rich WhatsApp message presentation (starting with `.menu`), strict Owner/User/Group access controls manageable from Web Settings, automatic social media downloading, a WhatsApp Sticker & Media studio, Phone Lookup, and full remote RelayHub administration — all running locally with zero paid APIs and zero extra QR scans.

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **Clean, rich WhatsApp UX + Interactive Native Poll Buttons**: Structured `.menu` + category sub-menus (`.menu <kategori>`), `.help <cmd>`, native WhatsApp typography (`*bold*`, `_italic_`, `` `mono` ``, `> quote`, tree dividers), quoted replies, live reaction feedback (`⏳` → `✅` / `❌`), AND **WhatsApp Native Interactive Poll Buttons** (`sendMessage({ poll })` + `decryptPollVote` — 100% native on Android/iOS/Desktop with zero ban risk!) for `.menu`, `.mode`, and `.preview <id>` (toggleable via `interactiveButtons: true`).
- **Strict Role & Group Allowlist Security**:
  - Default **Owner** IDs pre-seeded: `6285701530561` (`085701530561`) and `6281389841713` (`081389841713`).
  - **Role `Owner`**: Full access to all commands (RelayHub control, broadcasts, user/owner/group management, media tools, downloader, phone lookup).
  - **Role `User`** (added via Web Settings or Owner `.user add`): Access ONLY to safe utility commands (`.menu`, `.help`, `.ping`, `.dl`, `.mp3`, `.s`/`.sticker`, `.toimg`, `.brat`, `.wm`, `.cek`, and Auto-Download link detection). Cannot mutate RelayHub engine state, sources, routes, queue, settings, or broadcast to channels.
  - **DM Access**: Responds to registered `Owner` and `User` senders (including Owner's own self-chat / Saved Messages).
  - **Group Access**: Disabled for all groups by default. Only groups explicitly added to `allowedGroups` (via Web Settings live group picker OR Owner running `.group allow` inside a group) can invoke the bot — and inside an allowed group, **only registered Owners/Users** can trigger commands (optionally configurable in Settings to allow all members of an allowlisted group to use `User`-tier commands only, default `false` / registered-only for maximum safety).
  - **Unauthorized Senders / Non-Allowlisted Groups**: **Silent ignore** (zero reply, zero reaction) so normal chats and groups are never disturbed.
- **Auto-Download Social Links (Enabled by Default)**:
  - Detecting supported links (TikTok, X/Twitter, Instagram, YouTube) in authorized DM chats or allowlisted groups automatically downloads and replies with the clean media (plus explicit `.dl <link>` and `.mp3 <link>` commands). Toggleable ON/OFF in Settings.
- **Classic WA Bot Media & Sticker Studio (Local Sharp + FFmpeg)**:
  - `.s` / `.sticker` (static photo → 512×512 WebP sticker; short video/GIF ≤ 8s → animated WebP sticker) with embedded WhatsApp EXIF pack/author metadata (default pack `RelayHub`, configurable in Settings).
  - `.toimg` (reply sticker → PNG image).
  - `.brat <teks>` (render stylized text sticker WebP via Sharp SVG).
  - `.wm <teks>` (reply photo/video → stamp watermark using RelayHub's existing watermark engine).
- **RelayHub Remote Control & Interactive Reply-to-Action (Owner Only)**:
  - `.status`, `.health`, `.analytics [24h|7d]`, `.mode <auto|kurasi|jeda>`, `.draft`, `.queue [failed|pending]`, `.preview <id>`, `.approve <id|all>`, `.skip <id>`, `.retry <id|all>`, `.edit <id> <teks>`, `.sources`, `.sync [nama|all]`, `.post <teks>` (or photo/video with caption `.post` → broadcasts via RelayHub with Auto-Watermark), `.cek <nomor>`, `.tag <nomor> <label> [kategori]`, `.owner`, `.user`, `.group`, `.hidetag <teks>` (Owner-only inside allowlisted groups), `.bot <on|off>`.
  - **Reply-to-Action**: When Owner replies to a bot `.preview <id>` message with `.approve`, `.skip`, `.retry`, or `.edit <teks baru>`, the bot resolves the referenced `deliveryId` automatically without re-typing the ID.
- **Web Settings Management UI**:
  - Dedicated **Bot WhatsApp** card/section inside **Settings → WhatsApp & Kirim** (or dedicated Settings sub-panel) to configure: Master ON/OFF, Prefix (default `.`), Auto-Download toggle, Sticker pack/author metadata, Owner list, Allowed User list, Allowed Groups picker (populated from live Baileys joined groups), per-module toggles, and a live table of the last 50 executed bot commands.

### Non-Goals
- Supporting WAHA inbound webhooks in this phase (Baileys local driver only; UI clearly notes Baileys requirement).
- Paid third-party downloader APIs, CAPTCHA bypassing, or scraping behind login walls.
- AI chatbot / LLM conversational replies on arbitrary messages.
- Multi-device separate QR session (must reuse the existing connected Baileys socket).

### Anti-Goals (Failure Modes to Prevent)
- **Infinite Reply Loop**: Bot replying to its own message in self-chat and re-triggering itself.
- **History Replay Storm**: Re-executing old commands on WhatsApp reconnect (`append` sync events).
- **LID Lockout**: Rejecting an authorized Owner (`6285701530561` / `6281389841713`) because Baileys delivered their sender JID as `<digits>@lid` instead of `<digits>@s.whatsapp.net`.
- **Server Freeze / Memory Spike**: Multiple concurrent FFmpeg video/sticker conversions starving RelayHub's poller/HTTP server.
- **Chat Spam**: Replying "Kamu bukan owner!" to strangers or non-allowlisted groups.

---

## 3. Technical Constraints & Real Codebase Hooks

1. **Baileys Event & Reply Lifecycle (`src/server/adapters/destinations/whatsapp-baileys.ts`)**:
   - Currently listens to `sock.ev.on('messages.upsert', ({ messages }) => ...)` for contact caching.
   - Must check `type === 'notify'` (ignore `append`/history sync) and message age (`<= 120s`) before dispatching to the bot engine.
   - Must maintain a bounded in-memory `Set<string>` (`sentBotMessageIds`, max 500 FIFO) recording every `res.key.id` sent by the bot so self-chat replies (`fromMe === true`) never re-trigger the handler.
   - Must expose clean helpers on `LocalBaileysClient`:
     - `setMessageHandler(handler)` / event emitter for inbound live messages.
     - `sendReaction(jid, key, emoji)`
     - `sendBotReply(jid, content, quotedMsg)` (recording sent message ID automatically)
     - `downloadMediaBuffer(msg)` (via Baileys `downloadMediaMessage` with size guard).
2. **Sender Phone & LID Resolution**:
   - Resolve sender digits in priority order:
     1. If `fromMe` in a 1:1 self-chat (`remoteJid` matches own phone JID or own LID): sender = `this.phone` (normalized digits).
     2. Otherwise inspect `participantAlt` / `remoteJidAlt` (non-`@lid`), then `participant` / `remoteJid`.
     3. If still `@lid`, consult the persisted `wa-contacts-<accountId>.json` reverse LID→phone index (and populate reverse mapping whenever `messages.upsert` carries both `lid` and `phone`).
     4. Normalize Indonesian local numbers (`08...` → `628...`) via `normalizePhoneInput` before comparing against `ownerPhones` / `allowedUsers`.
   - Note: If the connected Baileys account itself (`this.phone`) texts itself in Saved Messages, should it be allowed? Only if `this.phone` is in `ownerPhones` OR if `allowSelfAccountAsOwner` is enabled (default `true` so the operator can always test/control from their own linked WA Saved Messages, toggleable in Settings!).
3. **Media Concurrency & Safety Caps**:
   - In-memory semaphore: max **2 concurrent heavy media jobs** (`dl` / `mp3` / `s` / `wm`); excess jobs queue briefly or reply `⏳ Sedang memproses media lain, coba sebentar lagi.` if queue > 4.
   - Limits: max download size `25 MB` (video) / `10 MB` (image), max video sticker duration `8s`, FFmpeg execution timeout `35s`, temp files always cleaned in `finally`.
4. **Media Downloader Resolution (Local & Zero Paid API)**:
   - **TikTok**: Reuse `src/server/engine/tiktok-media.ts` (clean no-WM MP4 + thumbnail fallback).
   - **X / Twitter**: Reuse existing `x-rettiwt.ts` / syndication media extractor to fetch direct photo/MP4 URLs.
   - **Instagram & YouTube**: Best-effort public metadata/media resolver + optional local `yt-dlp` binary auto-detection (if present on PATH, use `yt-dlp --no-playlist -f "best[filesize<25M]/best"` for YouTube/IG/TikTok/X with safe timeout and URL validation; if unavailable or restricted, return a clear honest message without bypassing anti-bot gates).
5. **WhatsApp Sticker EXIF Metadata**:
   - Inject standard WhatsApp WebP RIFF `EXIF` chunk (`sticker-pack-id`, `sticker-pack-name`, `sticker-pack-publisher`) using pure Node `Buffer` manipulation (zero extra npm dependencies).
6. **Persistence & Scoping (Builder Review Decisions)**:
   - Stored in SQLite `settings` table under key `wa_bot_config` (JSON, validated by Zod, merged with defaults containing `ownerPhones: ['6285701530561', '6281389841713']`).
   - `ownerPhones` is the SOLE source of truth for Owners; `allowedUsers` stores `User`-tier entries only (`{ phone, label? }`).
   - Single bot instance bound to `config.accountId` (`primary` default), resolving the workspace owning that account (fallback `'default'`). Outgoing `fromMe: true` messages are honored in Saved Messages (when `allowSelfAccount: true`) and allowlisted groups (for explicit `.commands` & `.group allow`), while 1:1 DMs with OTHER contacts completely ignore `fromMe: true` so sharing links with friends never spams Auto-Download.
   - `postDestinationIds: string[]` configurable in Settings; when empty, `.post` defaults to enabled WhatsApp destinations in the active workspace.
   - Command execution logs stored in a lightweight SQLite table `wa_bot_logs` retaining latest 200 entries exposed to Web Settings.

---

## 4. Approaches Considered

### Approach A — All-in-One Modular WA Bot Integrated in Local Baileys + Web Settings UI *(Selected)*
- **Architecture**: `src/server/engine/wa-bot/` modular folder (`types.ts`, `config.ts`, `access.ts`, `formatter.ts`, `media-tools.ts`, `downloader.ts`, `commands.ts`, `index.ts`) attached directly to `LocalBaileysClient` (`primary` account by default, or configurable account ID) inside the main Express/RelayHub process.
- **Pros**: Single WhatsApp QR session; direct zero-latency access to `RelayRepository`, `SourcePoller`, `PhoneLookup`, `Watermark`, and `BroadcastScheduler`; full Web Settings UI for Owner/User/Group allowlists and logs.
- **Trade-offs**: Scoped to local Baileys driver (not WAHA); requires careful concurrency & file-size limits so media jobs never slow down RelayHub polling.

### Approach B — Minimal Remote Control + Light Downloader Only
- **Architecture**: Only `.menu`, RelayHub controls, `.cek`, and basic `.dl` without sticker/media studio.
- **Trade-offs**: Faster to build, but misses `.s`, `.brat`, `.toimg`, `.mp3` — the signature features the user specifically wants in a full WA bot.

### Rejected: Standalone Bot Process
- Baileys cannot maintain two active sessions on the same WhatsApp credentials simultaneously without session conflict/logout.

---

## 5. Architecture & Module Design

### 5.1 Configuration Schema (`WaBotConfig`)
```ts
export interface WaBotConfig {
  enabled: boolean;               // default: true
  accountId: string;              // default: 'primary'
  prefix: string;                 // default: '.' (1-2 chars)
  ownerPhones: string[];          // default: ['6285701530561', '6281389841713']
  allowSelfAccount: boolean;      // default: true (linked WA account Saved Messages)
  allowedUsers: Array<{
    phone: string;                // normalized E.164 digits e.g. '628...'
    label?: string;
  }>;
  allowedGroups: Array<{
    jid: string;                  // '<id>@g.us'
    name: string;
    allowAllMembers: boolean;     // default: false (only Owners/Users can trigger)
  }>;
  postDestinationIds: string[];   // explicit destinations for `.post` (empty = enabled WA destinations)
  autoDownloadLinks: boolean;     // default: true
  interactiveButtons: boolean;    // default: true (WhatsApp Native Poll Buttons for .menu/.mode/.preview)
  modules: {
    relayControl: boolean;        // default: true (Owner only)
    downloader: boolean;          // default: true
    stickers: boolean;            // default: true
    phoneLookup: boolean;         // default: true
    groupTools: boolean;          // default: true (Owner only)
  };
  stickerPackName: string;        // default: 'RelayHub'
  stickerAuthor: string;          // default: 'mocasus'
  sendReactions: boolean;         // default: true (⏳ -> ✅ / ❌)
}
```

### 5.2 Command Map & Permissions
| Category | Command | Role | Description |
|---|---|---|---|
| **Menu** | `.menu [kategori]` | User / Owner | Rich box-framed main menu (hides Owner-only commands for `User` role) + category detail |
| | `.help <cmd>` | User / Owner | Usage examples & flags for a specific command |
| | `.ping` | User / Owner | Bot latency, uptime, memory, active WA & media worker queue |
| **Downloader** | *(Auto URL)* | User / Owner | Auto-detects TikTok / X / Instagram / YouTube links when `autoDownloadLinks: true` |
| | `.dl <url>` | User / Owner | Download clean video/images from URL |
| | `.mp3 <url>` *(or reply video)* | User / Owner | Extract MP3 audio via FFmpeg |
| **Stiker & Media** | `.s` / `.sticker [pack\|author]` | User / Owner | Convert sent/replied image or ≤8s video/GIF to WhatsApp WebP sticker with EXIF |
| | `.toimg` | User / Owner | Reply sticker → convert back to PNG image |
| | `.brat <teks>` | User / Owner | Generate stylized minimal text sticker WebP via Sharp SVG |
| | `.wm [teks]` | User / Owner | Reply photo/video → apply RelayHub watermark (custom text or saved default config) |
| **Intel** | `.cek <nomor>` | User / Owner | Full Phone Lookup (carrier, WA status, trust score, auto-tags, shared groups + WA avatar image if public) |
| | `.tag <nomor> <label> [kat]` | Owner | Save a phone tag directly to RelayHub's SQLite tag book |
| **RelayHub Control** | `.status` | Owner | Live mode, WA/X status, source/route/queue counts, 24h deliveries |
| | `.health` | Owner | X Cookie health, WA account pool, FFmpeg/Sharp/yt-dlp availability |
| | `.analytics [24h\|7d]` | Owner | Compact delivery success rate & top sources/failures |
| | `.mode <auto\|kurasi\|jeda>` | Owner | Switch RelayHub `relayMode` immediately |
| | `.draft` / `.queue [failed\|pending]` | Owner | List latest 8 matching deliveries with short 6-char IDs |
| | `.preview <id>` | Owner | Send full text + media preview; registers message ID for reply-to-action |
| | `.approve <id\|all>` / `.skip <id>` / `.retry <id\|all>` | Owner | Approve/skip/retry deliveries (works via reply to `.preview` without ID!) |
| | `.edit <id> <teks>` | Owner | Edit draft text (also works via reply to `.preview`) |
| | `.sources` / `.sync [nama\|all]` | Owner | List sources or trigger immediate sync |
| | `.post <teks>` *(or media + caption)* | Owner | Quick broadcast to default/active destinations (supports Auto-Watermark) |
| **Admin & Grup** | `.owner list\|add\|del <no>` | Owner | Manage Owner phone numbers |
| | `.user list\|add\|del <no> [nama]` | Owner | Manage `User`-role allowed numbers |
| | `.group allow\|deny\|list` | Owner | Add/remove current group (or list) in `allowedGroups` |
| | `.hidetag <teks>` | Owner | Mention all members cleanly in an allowlisted group |
| | `.bot <on\|off>` | Owner | Pause/resume bot command processing (Owners can always send `.bot on`) |

### 5.3 Reply-to-Action Context Store
- In-memory TTL map (`Map<botMessageId, { kind: 'delivery-preview', deliveryId: string, expiresAt: number }>`, 60-minute TTL, capped at 200 entries).
- When an Owner replies to a `.preview` message with `.approve`, `.skip`, `.retry`, or `.edit <new text>`, the bot resolves `deliveryId` from `msg.message.extendedTextMessage.contextInfo.stanzaId`.

### 5.4 Backend HTTP API
- `GET /api/wa-bot/config` — returns sanitized `WaBotConfig`, live Baileys status, and `yt-dlp`/FFmpeg/Sharp capabilities.
- `PUT /api/wa-bot/config` — validates via Zod, normalizes all phone numbers to E.164 digits, persists to SQLite `settings`, updates live bot engine immediately.
- `GET /api/wa-bot/logs` — returns latest 50 command execution records (`id`, `senderPhone`, `senderRole`, `chatType`, `chatName`, `command`, `status`, `durationMs`, `error`, `createdAt`).
- `DELETE /api/wa-bot/logs` — clears bot command logs.

### 5.5 Web Settings UI
- Added inside **Settings → WhatsApp & Kirim** (`web/src/components/settings/SettingsWaBotCard.tsx`, lazy-loaded or modular sub-card):
  - Master Bot Switch + Baileys connection badge + Prefix input (`.`) + Auto-Download Link toggle + Reactions toggle.
  - **Daftar Owner** (chips with `6285701530561` & `6281389841713` pre-filled, add/remove with guard against removing the last owner).
  - **Daftar User Terdaftar** (add phone + optional label + role `User`/`Owner` + delete).
  - **Allowlist Grup WhatsApp** (1-click picker loading joined groups from `GET /api/whatsapp/groups`, toggle `Izinkan semua member grup (role User)` per group, remove button).
  - **Saklar Modul & Metadata Stiker** (toggle Downloader, Stiker, Cek Nomor, Kendali RelayHub, Grup Tools; input Pack Name & Author).
  - **Riwayat Perintah Terakhir** (compact live log list + Refresh & Clear).

---

## 6. What Is Left to the Builder
- Exact file splits inside `src/server/engine/wa-bot/` and unit test structure (`tests/wa-bot.test.ts` covering access control, LID resolution, anti-loop, reply-to-action, command parsing, EXIF WebP chunk builder, and HTTP config API).
- Exact SVG layout typography for `.brat` sticker rendering via Sharp.
- Exact UI styling details inside `SettingsWaBotCard.tsx` matching RelayHub's existing dark/light design tokens.
