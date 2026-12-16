# Changelog

Catatan lengkap setiap pembaruan, perbaikan, dan fungsi pada RelayHub.

## v2.3.0 — 2026-12-16

### Auto-Watermark Video FFmpeg & Upgrade Watermark Studio
- **Pipeline Watermark Video Penuh (`src/server/engine/watermark.ts`, `Dockerfile`)**: Memperbaiki bug auto-watermark yang sebelumnya hanya bekerja pada foto — kini semua video dari **upload lokal**, **TikTok**, maupun **URL video X / remote** otomatis diberi watermark menggunakan **FFmpeg + Sharp PNG overlay** (lengkap dengan auto-deteksi binary FFmpeg Windows via WinGet/Scoop/Chocolatey, overlay scaling `scale=rw:rh` untuk video vertikal 9:16, dan log terstruktur).
- **Watermark Studio v2 (`WatermarkStudio.tsx`, `WatermarkOverlay.tsx`)**: Layout baru Canvas + 2-Tab Inspector (`Isi & Posisi` | `Gaya & Ukuran`), drag langsung di canvas dengan magnetic center snap, slider perbandingan **Before / After**, variabel dinamis (`{{channel}}`, `{{author}}`, `{{source}}`, `{{date}}`, `{{time}}`), backdrop `Pill` / `Outline` / `Tanpa Latar`, preset kustom pengguna, multi-aspek (`16:9`, `1:1`, `9:16`), serta tombol **Tes Video** (`POST /api/watermark/preview-video`, `GET /api/watermark/capabilities`).

### Auto-Dedup Visual (Perceptual Image dHash) & Deteksi Topik Bebas Polusi
- **64-Bit Perceptual Image Hashing (`src/server/engine/dedup.ts`, `deliveries.media_hashes`)**: Membandingkan sidik jari visual gambar & thumbnail video via Sharp (Hamming distance ≤ 6 bit / kemiripan visual ≥ 90,6%) sehingga re-upload gambar promo yang sama lintas akun & beda bahasa (ID vs EN) dengan URL CDN berbeda tetap otomatis dicegat (`Auto-Dedup: ... — gambar identik`).
- **Normalisasi Teks & Frasa Judul Bebas Hashtag/Stopword**: Menghapus `#hashtag` & kata sambung EN/ID sebelum menghitung kemiripan topik (`isContentSimilar`) serta mencocokkan frasa judul 4 kata (`hasLeadingPhraseMatch`) tanpa false-positive pada spam hashtag TikTok antar hero berbeda.
- **Fix Workspace Scope & Manual Publish Fingerprinting**: `SourcePoller` kini membaca settings sesuai `source.workspaceId`, dan `POST /api/sources/:id/publish-post` ikut menyimpan hash teks/URL/visual ke SQLite.

### Redesign Compose, Queue, Analytics, Routes, Sources & Destinations
- **ComposeTab Redesign (`ComposeTab.tsx`)**: Open-canvas 7/5 split dengan writing sheet bersih, action dock terpadu, tray Template/URL/Pustaka collapsible, dan live preview autentik WhatsApp/Telegram/Discord/Webhook lengkap dengan video playable & live `WatermarkOverlay`.
- **QueueTab Polish (`QueueTab.tsx`, `/api/deliveries/batch`)**: Unified 6-status bar dengan hitungan akurat workspace-wide, filter Sumber & Tujuan, pengelompokan per hari, ticker hitung mundur bersama, multi-select + floating batch bar, aksi Skip/Delete, dan slide-over Inspector Drawer + inline Draft editor (`Ctrl+Enter`).
- **AnalyticsTab Observability (`AnalyticsTab.tsx`, `GET /api/analytics?range=24h|7d|30d`)**: Rentang waktu `24 Jam / 7 Hari / 30 Hari`, grafik adaptif, **Heatmap Aktivitas 24 Jam**, breakdown performa per platform, daftar **Top Penyebab Gagal**, dan ekspor CSV.
- **RoutesTab Visual Flow & Live Template Sandbox (`RoutesTab.tsx`, `POST /api/routes/preview`)**: Mode **Visual Flow** 3-kolom interaktif + **Live Template Sandbox** berbasis server yang menguji filter & template langsung memakai post terbaru dari sumber aslinya (atau teks uji kustom) dengan tombol 1-klik **Dry-Run**.
- **SourcesTab & DestinationsTab Slide-Over Inspector Drawers**: Badge kesehatan sumber & status online/offline akun WA (+ quick `Scan QR`), editor cepat interval polling di Drawer, serta wiring **`WatermarkStudio`** penuh untuk watermark kustom per saluran.

### Liquid Glass Navigation, Arsitektur & Performa
- **Liquid Glass Nav & Sidebar Motion (`SettingsTab.tsx`, `Sidebar.tsx`, `App.tsx`, `index.css`)**: Navigasi 4 kategori Settings & Sidebar memakai kapsul kaca cair, meniskus bercahaya, `RippleButton` tetesan air (`@animate-ui/react`), transisi tab workspace searah, serta judul `AnimeTitle` berbasis `animejs`.
- **Modularisasi `SettingsTab` & Optimasi Bundle Vite (`vite.config.ts`)**: `SettingsTab.tsx` dipecah dari **2.976 baris → 452 baris** menjadi 4 sub-modul kategori (`web/src/components/settings/`), dan `manualChunks` memangkas bundle utama `index.js` dari **782 kB → 124,6 kB** tanpa warning chunk.
- **Remotion Showcase Studio (`video/`)**: Proyek video programmatic Remotion 5 scene (`1080p` & `9:16` Reel) siap render lokal.

---

## v2.2.0 — 2026-12-14

### Video TikTok Otomatis (MP4 & Slideshow) + Streaming Media Proxy
- **Resolver Video TikTok Just-in-Time (`src/server/engine/tiktok-media.ts`)**: Sumber TikTok (`@username` publik maupun bridge RSSHub) kini otomatis mengunduh file video `MP4` bersih tanpa watermark (serta mendeteksi post slideshow foto TikTok) tepat saat pengiriman berlangsung — hemat kuota & tidak basi meski antrean tertunda Quiet Hours.
- **Regional Embed CDN + Multi-Fallback**: Memprioritaskan TikTok official regional embed `playAddr` (dengan cookie sesi, `Referer`, cache per akun 3 menit, deduplikasi in-flight, dan auto-retry 3x saat koneksi putus sesaat), diikuti fallback TikWM API/proxy, lalu fallback aman ke thumbnail + link jika ukuran melampaui batas.
- **Streaming `/api/media-proxy` (`206 Partial Content`)**: Proxy media kini melakukan streaming langsung (`Readable.fromWeb().pipe(res)`) tanpa kompresi gzip untuk video, lengkap dengan `poster` thumbnail dan `preload="none"` di Pratinjau agar membuka 10 video sekaligus tetap ringan dan cepat.
- **Upload Video Discord (`src/server/adapters/destinations/discord.ts`)**: Adapter Discord Webhook kini mendukung upload video MP4 multipart hingga `10 MB` dengan fallback otomatis ke embed thumbnail + tautan sumber jika ukuran video di atas batas Discord.
- **Upgrade Item TikTok Lama Otomatis (`src/server/db/repositories.ts`)**: Item TikTok lama yang sebelumnya tersimpan sebagai cover foto otomatis di-upgrade ke metadata video MP4 saat poll ulang atau saat klik **Kirim Langsung** dari Pratinjau.

### Pembersih & Pemilah Postingan X (Hapus Massal Kecuali yang Di-Pin)
- **X Account Tweet Cleaner (`src/server/engine/x-cleaner.ts`, `/api/settings/x-cleaner/*`)**: Hapus massal postingan pada akun Cookie X aktif sambil **melindungi tweet yang di-pin (`pinnedTweets`) secara ketat** di server, membedakan tweet/reply milik sendiri (`unpost`) vs repost (`unretweet`), serta melewati tweet akun lain dalam thread.
- **Filter Lanjutan & Pemilah Interaktif (`web/src/components/XDeleteTweetsModal.tsx`)**:
  - Default paling aman (**Hanya Tweet Asli** — Replies & Repost otomatis dilindungi), 3 preset cepat, dan 3 toggle kategori independen (`Tweet Asli`, `Replies`, `Repost / RT`) dengan hitungan live.
  - Filter lanjutan: umur minimum (`> 7 / 30 / 90 / 365 hari`), lindungi tweet populer (`Likes ≥ 10 / 50 / 100 / 500`), filter media (`Semua` / `Khusus Media` / `Khusus Teks`), kata kunci dilindungi (`excludeKeywords`), dan filter kata wajib (`includeKeywords`).
  - **2 Mode Pemilihan**: *Hapus Massal + Filter* (klik **Lindungi** per tweet untuk dikecualikan) dan *Pilih Manual* (`onlyIds` untuk menghapus hanya tweet tertentu), lengkap dengan pencarian, urutan (`Terbaru`, `Terlama`, `Likes Terbanyak`, `Tipe`), konfirmasi ketik `HAPUS @username`, jeda anti-ban `~1.2s`, auto-stop saat `HTTP 429`, dan tombol **Hentikan Sekarang**.

### Source Catalog, Smart Discovery, Multi-Media & Auto-Dedup
- **Source Catalog & Smart Discovery (`src/server/catalog/`, `SmartAddModal.tsx`)**: Katalog sumber terkurasi berbasis topik, pencarian cepat, dan penemuan akun langsung lintas X, Bluesky, dan GitHub Releases (`POST /api/sources/from-catalog`, `GET /api/catalog/*`, `GET /api/discover/*`).
- **Multi-Media Publishing & Auto-Dedup Lanjutan**: Dukungan pengiriman multi-foto & media campuran pada WhatsApp Baileys, WAHA, dan Telegram `sendMediaGroup`; peningkatan deduplikasi lintas sumber (`tests/dedup.test.ts`); sinkronisasi driver/sesi WAHA + pindai grup cepat; kompresi respons HTTP (`compression`); serta dukungan Trakteer & ikon SVG brand lokal.

### Polish UI/UX & Sistem Motion (`@animate-ui/react`, `motion`)
- **Kalibrasi Motion Global (`web/src/index.css`, `web/src/main.tsx`)**: Menyatukan seluruh kurva ke token `--ease-out` (`cubic-bezier(0.23, 1, 0.32, 1)`) & `--ease-drawer` (`cubic-bezier(0.32, 0.72, 0, 1)`), menghapus `transition-all`, menggeser progress bar lewat `translateX` GPU-composited, membatasi efek hover ke pointer desktop (`hover:hover`), dan mengubah `prefers-reduced-motion` menjadi fade lembut tanpa gerakan.
- **Dialog Dangerous yang Tenang & Nyaman di Mata**: Mengganti tema merah penuh pada dialog hapus tweet X menjadi permukaan True-Black Minimal / Light neutral dengan aksen merah terukur hanya pada header badge, status hapus, dan tombol eksekusi destruktif, lengkap dengan transisi modal presisi, gliding tab indicator (`layoutId`), dan disclosure animasi.

---

## v2.1.0 — 2026-12-08

### Dual-Interface: Split Ops Console TUI, Interactive Launcher & Scriptable CLI
- **Interactive Mode Launcher (`npm start` / `npm run run` / `relayhub launch`)**: Menu interaktif bersih di terminal dengan navigasi keyboard (`↑/↓`, `1–5`) dan klik/scroll mouse untuk memilih **CLI Split Ops Console TUI**, **Web GUI (Browser)**, **Web GUI + CLI TUI (Keduanya)**, **Headless Server (API Only)**, atau **Background Daemon (Permanen)**.
- **Split Ops Console TUI (`relayhub` / `npm run cli`)**: Antarmuka terminal True-Black `#09090B` / `#111114` double-buffered zero-flicker dengan 8 tab penuh paritas (`Overview`, `Compose`, `Sources`, `Destinations`, `Routes`, `Queue`, `Analytics`, `Settings`), split List + Inspector permanen, QR WhatsApp terminal (`small: true`), Command Palette (`Ctrl+K` / `:`), Workspace Switcher (`w`), Relay Mode Switcher (`m`), Privacy Mode (`p`), bracketed paste, serta dukungan mouse klik/scroll.
- **Inline Multi-Line Editor Modal (`e`) & External `$EDITOR` (`E`)**: Edit caption draft di Queue atau tulis broadcast multi-baris di Compose langsung di dalam modal editor TUI (lengkap dengan nomor baris, `Enter` baris baru, multi-line paste, penghitung karakter Discord/WA/TG, dan simpan cepat `Ctrl+S`) tanpa perlu keluar ke Notepad, sambil tetap menyediakan `$EDITOR` eksternal di tombol `E`.
- **Live Stream SSE Event Filter (`F` / klik chip)**: Filter panel Live Stream SSE di bagian bawah TUI ke `ALL`, `DELIVERY`, `ERROR`, atau `WA` secara real-time, termasuk menampilkan error polling sumber dan status WhatsApp logout.
- **Smart Attach + Embedded Headless Engine (`data/.runtime.json`)**: CLI/TUI otomatis menempel ke server lokal/Docker/VPS yang sudah berjalan (`--url`, `--token` / `RELAYHUB_TOKEN`, `-w`), atau menjalankan engine headless tertanam dengan proteksi single-owner dan `PRAGMA busy_timeout = 5000`.
- **Non-Interactive CLI (`--json`, `NO_COLOR`)**: Subcommand lengkap untuk automasi & piping (`status`, `mode`, `workspace`, `wa`, `sources`, `dest`, `routes`, `queue`, `compose`, `broadcasts`, `analytics`, `settings`, `logs`) dengan resolusi prefix ID 8–10 karakter.

### Background Daemon, Auto-Alert & Per-Source Auto-Backoff
- **Background Daemon Manager (`relayhub daemon start|stop|restart|status|logs` / `npm run daemon`)**: Jalankan RelayHub di background secara terlepas dari jendela terminal (`detached: true`, log tersimpan di `data/daemon.log`), sehingga menutup PowerShell/SSH tidak menghentikan auto-post dan TUI bisa attach/keluar kapan saja.
- **Auto-Alert Webhook Cookie X Expired & WA Logout (`src/server/engine/alerts.ts`)**: Otomatis mengirim notifikasi ke `alertWebhookUrl` dengan cooldown 30 menit (anti-spam) saat Cookie X gagal dengan error autentikasi (`401`/`403`/expired) atau saat sesi WhatsApp logout dari HP (`DisconnectReason.loggedOut`).
- **Per-Source Exponential Auto-Backoff (`src/server/engine/poller.ts`)**: Sumber yang gagal polling beruntun otomatis menerapkan backoff eksponensial (`5m` → `10m` → `20m` → maks `30m`), tercatat di `lastError`, dan langsung reset ke interval normal begitu poll berikutnya berhasil.

### Perbaikan Stabilitas & UX
- **Auto-Resume WhatsApp Baileys**: Memperbaiki bug sesi WhatsApp tersimpan yang tampil `DISCONNECTED` saat membuka TUI/server dengan sinkronisasi `startRuntimeLoops()` dan refresh otomatis saat SSE terhubung.
- **Dekode Entitas HTML (`src/shared/html-entities.ts`)**: Otomatis mengubah entitas HTML seperti `&amp;`, `&gt;`, `&lt;`, `&quot;`, dan kode numerik menjadi karakter normal pada post X, RSS, YouTube, Telegram Public, pratinjau, template, dan worker pengiriman.
- **Perbaikan Fokus Drawer & Layout Sources Web GUI**: Memperbaiki input di Drawer yang kehilangan fokus per ketikan (`onCloseRef`) dan merapikan preset interval polling di halaman Sources.

---

## v2.0.0 — 2026-12-07

### Pilar 1: Multi-Workspace & Pool Multi-Account WhatsApp (Auto-Migrasi 100% Aman)
- **Multi-Workspace (`workspaces`, `X-Workspace-Id`)**: Pisahkan Sources, Destinations, Routes, Queue, Compose, Analytics, Mode Operasi (`Autopilot`/`Kurasi`/`Standby`), dan Watermark default per brand lewat **Workspace Switcher** di sidebar — sementara Cookie X tetap dipakai bersama secara global agar hemat setup.
- **Pool Multi-Account WhatsApp (`wa_accounts`, `LocalBaileysPool`)**: Tautkan beberapa nomor WhatsApp sekaligus, masing-masing dengan sesi & QR scan sendiri (`data/baileys-auth-<accountId>`), lalu pilih akun pengirimnya pada tiap Saluran atau Grup WA.
- **Auto-Migrasi Nol Kehilangan Data**: Database v1.x dan sesi `data/baileys-auth` lama otomatis dimigrasikan ke `Default Workspace` dan `WhatsApp Utama` tanpa perlu scan QR ulang atau membuat ulang route.

### Pilar 2: Media Studio, Upload Lokal & Watermark Logo PNG
- **Drag-and-Drop Upload Lokal & Pustaka Media (`data/uploads/`, `/api/uploads`)**: Unggah langsung foto (JPG/PNG/WebP/GIF maks 15 MB) atau video MP4 (maks 50 MB) dari komputer di tab Compose tanpa butuh URL hosting eksternal, lengkap dengan Pustaka Media untuk memakai ulang atau menghapus file. File lokal otomatis dikirim langsung sebagai Buffer ke Baileys, WAHA, Telegram, dan Discord.
- **Watermark Logo PNG + Logo & Teks (`src/server/engine/watermark.ts`)**: Studio Watermark kini mendukung 3 mode (`Teks`, `Logo PNG`, dan `Logo + Teks`), galeri logo PNG transparan, pengatur skala logo, dan render uji server-side Sharp.
- **Override Watermark per Tujuan (`watermarkMode`: `inherit` / `custom` / `off`)**: Setiap tujuan di halaman Destinations bisa mengikuti default workspace, memakai teks/logo watermark kustom sendiri, atau mematikan watermark khusus untuk saluran tersebut.

### Pilar 3: Ekspansi 6 Platform Baru (10 Sumber × 5 Tujuan)
- **4 Sumber Baru**:
  - **Instagram** (`instagram` — profil publik + opsi Bridge RSSHub / cookie `sessionid`)
  - **TikTok** (`tiktok` — profil publik + opsi Bridge RSSHub)
  - **Threads** (`threads` — profil publik / Bridge RSSHub)
  - **GitHub Releases** (`github-releases` — pantau rilis versi & changelog repo `owner/repo` gratis via GitHub API)
- **2 Tujuan Baru**:
  - **Grup WhatsApp (`whatsapp-group`, `@g.us`)** lengkap dengan tombol 1-klik **Pindai Grup** auto-discovery dari akun WA yang terhubung.
  - **Custom Outbound Webhook (`webhook-out`)**: Kirim payload JSON terstruktur + header secret opsional ke n8n, Make, Zapier, WordPress, atau bot kustom.

### Pilar 4: Keandalan Polling X, Keamanan Akses & Performa Dashboard
- **Auto-Retry Transien, Stagger & Proxy X (`xProxyUrl`)**: Adapter X (`src/server/adapters/sources/x-rettiwt.ts`) kini mendukung timeout 20 detik, auto-retry hingga 3x dengan fallback transport `fetch` Node 24 untuk gangguan `ECONNRESET`/`socket hang up`/`ETIMEDOUT`, pelestarian pesan error asli (tidak lagi tertelan menjadi `Unknown error`), polling X bergantian di `SourcePoller`, serta pengaturan **Proxy X (HTTP/HTTPS/SOCKS5)** langsung di Settings UI.
- **Opsional Proteksi Password Dashboard (`DASHBOARD_PASSWORD`)**: Kunci akses dashboard & API memakai cookie sesi `HttpOnly` bertanda tangan HMAC-SHA256 (atau header `Authorization: Bearer`) saat dipasang di LAN/VPS, tanpa mengganggu endpoint `/api/health` dan `/api/webhooks/in/:sourceId`.
- **Queue Countdown & Kirim Sekarang (`POST /api/deliveries/:id/send-now`)**: Menampilkan hitungan mundur live pada job `PENDING` yang sedang menunggu jadwal retry atau Quiet Hours, lengkap dengan tombol **Kirim Sekarang** untuk melepas penundaan seketika.
- **Code-Splitting Tab Dashboard**: `QueueAndSettings.tsx` dipecah menjadi `QueueTab.tsx` dan `SettingsTab.tsx`, serta 7 tab sekunder dimuat secara `React.lazy`—memangkas bundle utama Vite dari `534 KB` menjadi `325 KB` tanpa peringatan chunk.

---

## v1.5.2 — 2026-12-07

### Polish Compose, Polish Destinations, & Tombol GitHub Stars
- **Tombol GitHub + Jumlah Stars Live (`GET /api/github/stats`)**: Ditambahkan pill tombol GitHub di top navbar (beserta tautan di footer sidebar) yang menampilkan jumlah *stars* repositori `mocasus/relay-hub` secara langsung dengan cache server 5 menit dan fallback aman saat offline.
- **Polish Halaman Compose**: Toolbar format teks cepat (`*Tebal*`, `_Miring_`, `~Coret~`, `` `Mono` ``, poin daftar), tombol `Pilih semua` / `Kosongkan` tujuan, pemilih jenis media segmented (`Foto` / `Video`), tab pratinjau multi-tujuan dengan indikator batas karakter per platform (`1024c` Telegram / `2000c` Discord / `4096c` WhatsApp), badge tujuan pada riwayat broadcast, serta tombol 1-klik **Salin** untuk memakai ulang broadcast lama ke editor.
- **Polish Halaman Destinations**: Strip ringkasan 4 metrik platform (`Total`, `Saluran WA`, `Telegram`, `Discord`), tombol **Tambahkan Semua** untuk saluran WA hasil auto-discovery, filter tab platform + pencarian cepat, tombol **Salin ID**, dan aksi **Edit** langsung untuk mengubah nama atau konfigurasi tujuan tanpa menghapusnya.
- **Pembaruan README & Screenshot Terbaru**: Menambahkan screenshot terbaru untuk `Compose`, `Destinations`, dan `Overview` lengkap dengan tombol GitHub Stars dan Privacy Blur aktif.

---

## v1.5.1 — 2026-12-07

### Polish Auto Watermark Foto & Tampilan & Privasi
- **6 Pilihan Jenis Font Watermark (`fontFamily`)**: Mendukung `Modern Sans`, `Tech Mono`, `Editorial Serif`, `Bold Display`, `Soft Rounded`, dan `Signature` (italic) baik pada pratinjau instan maupun komposisi server-side Sharp.
- **Preset Gaya Cepat & Uji Foto Lokal di Watermark Studio**: 4 preset gaya 1-klik (`Sudut Rapi`, `Signature Miring`, `Cap Editorial`, `Diagonal Anti-Curi`), unggah foto lokal sementara untuk menguji keterbacaan watermark di foto asli, serta kartu slider yang lebih rapi.
- **Redesign Bagian Tampilan & Privasi**: Dipisah menjadi 2 panel terstruktur (**Privasi Layar** dan **Personalisasi Antarmuka**) dengan ikon bingkai konsisten, badge status `Aktif`/`Nonaktif`, kontrol segmented seragam untuk Tema (`Gelap`/`Terang`) dan Kerapatan (`Nyaman`/`Kompak`), serta grid 5 kolom sejajar untuk **Warna Aksen Dashboard** tanpa wrapping berantakan.

---

## v1.5.0 — 2026-12-07

### Auto Watermark Foto, Template Compose, & Tampilan & Privasi Baru
- **Auto Watermark Foto (`sharp`, `src/server/engine/watermark.ts`)**: Tempel watermark otomatis pada setiap foto sebelum terkirim ke Saluran WhatsApp (Baileys & WAHA), Telegram, Discord, dan Compose Broadcast. Mendukung pengaturan teks, 6 posisi (`Kiri Atas`, `Kanan Atas`, `Kiri Bawah`, `Kanan Bawah`, `Tengah`, `Diagonal Tile`), opasitas (`10%–100%`), ukuran teks (`1–10`), jarak tepi (`6–80px`), rotasi (`-45°` hingga `+45°`), warna kustom, latar pill semi-transparan, pratinjau instan di Settings, serta tombol **Uji Render Sharp** (`POST /api/watermark/preview`).
- **Teks Bersih Bebas Prefix `RT @username:` (`stripRtPrefix`)**: Filter pembersihan otomatis awalan `RT @username:` (aktif secara bawaan) plus pengambilan teks utuh retweet di adapter X agar preset **Teks Bersih** (`{{text}}`) benar-benar bersih tanpa label RT maupun handle sumber.
- **Polish Template Route & Tombol Hapus Semua**: Bagian **Template Caption** di drawer Routes dirapikan ke dalam panel terstruktur dengan tombol 1-klik **Hapus semua**, grup **Preset Cepat**, **Sisipkan Variabel**, serta pratinjau saluran real-time.
- **Template Broadcast di Compose**: 5 template siap pakai (`Pengumuman`, `Promo & Diskon`, `Update Terkini`, `Reminder Jadwal`, `Ringkasan Harian`), simpan & hapus template kustom milik sendiri di browser, plus tombol **Bersihkan** teks.
- **3 Fitur Baru di Tampilan & Privasi**:
  1. **Auto-Blur Saat Pindah Tab**: Menyalakan Mode Privasi secara otomatis setiap kali tab ditinggal/minimize (aman saat screen-share).
  2. **Kerapatan Tampilan (`Nyaman` / `Kompak`)**: Memadatkan ruang kartu dan daftar agar lebih banyak sumber, route, dan antrean muat di satu layar.
  3. **Warna Aksen Dashboard**: 5 tema aksen terkalibrasi kontras tinggi untuk mode Gelap dan Terang (`Emerald`, `Biru`, `Amber`, `Violet`, `Monokrom`).

---

## v1.4.0 — 2026-12-07

### Multi-Route Fan-Out, Anti-Double-Post & Polished Dropdown
- **Multi-Source × Multi-Destination Routes (`POST /api/routes/batch`)**: Buat banyak route sekaligus dari 1 atau beberapa Sumber ke 1 atau beberapa Tujuan dalam satu form; pasangan yang sudah terdaftar dilewati otomatis. Edit route juga mendukung pergantian tujuan langsung.
- **Auto-Detect Anti Double Post (`dedupEnabled`, `dedupWindowHours`)**: Mesin fingerprinting konten ([dedup.ts](src/server/engine/dedup.ts)) menormalisasi teks (SHA-256) dan canonical URL (menghapus parameter pelacakan) lintas sumber dalam jendela waktu 1–168 jam (default 48 jam) agar konten yang sama tidak pernah terkirim ganda ke saluran tujuan yang sama.
- **Custom Multi-Select Dropdown (`RichSelectDropdown`)**: Dropdown pemilihan Sumber dan Tujuan di tab Routes dilengkapi pencarian cepat, ikon platform resmi (WhatsApp, Telegram, Discord, X, YouTube, Bluesky, RSS, Webhook), badge platform, tombol Pilih Semua, serta chip pilihan yang dapat dihapus satuan.

### Fitur Sidebar Baru, Pratinjau Media & Responsivitas Penuh
- **Compose & Broadcast Scheduler (`Compose`)**: Tulis pengumuman/promo manual + lampiran media, pratinjau langsung, kirim instan ke banyak saluran, atau jadwalkan pengulangan berkala otomatis (tiap 4/6/12/24 jam) yang tersimpan di SQLite (`scheduled_posts`).
- **Analytics 7 Hari (`Analytics`)**: Ringkasan Total Terkirim, Tingkat Sukses %, Rata-rata/Hari, Broadcast Aktif, grafik batang 7 hari terakhir, serta daftar Sumber & Tujuan teraktif.
- **Pratinjau Media & Kurator Post Selektif (`PostPreviewDrawer`)**: Menampilkan foto asli (dengan lightbox zoom) dan pemutar video via proxy HTTPS aman (`GET /api/media-proxy`), deteksi status `Sudah dipost` / `Belum dipost`, edit caption inline, dan kirim satuan/batch langsung dari pratinjau.
- **Queue Polish, WCAG AAA Light Mode, Dynamic Mode SVG Favicon & Portal Drawers**: Ringkasan antrean 5 status, aksi massal Setujui Semua Draft / Ulangi Gagal, kontras mode terang >7:1 AAA, favicon SVG dinamis mengikuti mode aktif, sidebar desktop terkunci penuh saat scroll, floating portal toast, serta 0px horizontal overflow di layar mobile `375px` hingga desktop.

---

## v1.3.0 — 2026-12-07

### Sumber Baru & Auto-Thread X
- **YouTube Channel Feed (`youtube`)**: Pantau channel YouTube cukup dengan menempel `@handle`, URL channel, atau Channel ID (`UC...`). Mengambil Atom Feed resmi YouTube tanpa perlu API key — lengkap dengan judul, deskripsi ringkas, tautan video, dan thumbnail.
- **Custom Inbound Webhook (`webhook`, `POST /api/webhooks/in/:sourceId`)**: Buat endpoint webhook unik bertoken rahasia untuk menerima push JSON dari n8n, Make, Zapier, scraper Instagram/TikTok, atau skrip kustom langsung ke mesin filter, antrean, dan Saluran WhatsApp RelayHub. Dilengkapi tombol 1-klik **Salin URL** dan **Tes Push** serta dukungan RSSHub Bridge (Instagram/TikTok) di tab RSS.
- **Auto-Thread Combiner (`combineThreads`)**: Opsi per-route untuk menggabungkan balasan beruntun dari penulis X yang sama (utas/thread) menjadi satu postingan utuh yang rapi beserta lampiran medianya, tanpa membanjiri saluran.

### Tata Letak Mode & Suite Settings Lengkap
- **Relokasi Mode Operasi yang Harmonis**: Pengendali **Autopilot / Kurasi / Standby** dipindahkan dari tengah topbar ke panel vertikal di **Sidebar Kiri** (dengan animasi thumb vertikal halus) serta dipadukan dengan pill dropdown seragam di sisi kanan topbar agar sejajar dengan pill WhatsApp dan X.
- **Pengaturan Pengiriman & Anti-Spam Lanjutan**: Tambahan kontrol `maxSendJitterMs` (jitter acak maks), `maxDeliveryAttempts` (batas retry 1–10x), `defaultPollIntervalSec` (interval cek default sumber baru), dan `retentionDays` (masa retensi log).
- **Notifikasi Alert Error (`alertWebhookUrl`)**: Kirim alert otomatis ke Discord Webhook atau endpoint kustom saat ada pengiriman gagal permanen, lengkap dengan tombol **Kirim Alert Tes**.
- **Backup & Restore Konfigurasi JSON (`GET /api/config/export`, `POST /api/config/import`)**: Ekspor seluruh Sources, Destinations, dan Routes ke file JSON dengan sensor otomatis pada cookie/token rahasia, plus impor cepat lintas perangkat.
- **Pemeliharaan Database & Diagnostik Diperkaya (`POST /api/maintenance/cleanup`)**: Menampilkan ukuran file SQLite (`KB`), total item, dan total pengiriman, ditambah tombol pembersihan log lama dan kontrol Tampilan & Mode Privasi langsung di Settings.

---

## v1.2.0 — 2026-12-06

### Fitur Baru & Peningkatan UI/UX
- **Navbar Sliding Mode Switcher**: Pemilih mode operasi (`Autopilot`, `Kurasi`, `Standby`) dipindahkan langsung ke top navbar dengan indikator geser (*sliding pill*) beranimasi spring dan update optimistik sehingga perpindahan mode terasa instan dari halaman mana pun.
- **Mode Privasi Ala Telegram Spoiler (`PrivacyValue`)**: Tombol sembunyikan info sensitif di top navbar dan bagian Koneksi. Otomatis mem-blur nomor WhatsApp (`+62...`), detail sesi, JID saluran `@newsletter`, dan ID tujuan dengan efek shimmer frosted-glass; klik teks mana pun untuk mengintip sementara tanpa membuka semua data.
- **Persiapan 1-Klik (`One-Click Setup`) di Overview**: Checklist interaktif 3 langkah (`WhatsApp` -> `Cookie X` -> `Jalur Auto-Post`) lengkap dengan progress bar, tombol **Auto-Impor Saluran WA**, drawer tempel Cookie X 1-klik, dan wizard **Setup Jalur Auto-Post 1-Klik** yang membuat Sumber X, Tujuan Saluran WA, dan Route sekaligus dalam satu aksi.
- **Polish Halaman Routes**: Tampilan setiap route ditingkatkan menjadi kartu alur visual (`[Logo Sumber] ──▶ [Logo Tujuan]`) dengan indikator aliran animasi, saklar toggle aktif/jeda langsung, tombol **Duplikat** aturan route, preset template caption 1-klik, serta pratinjau gelembung pesan ala Saluran WhatsApp.
- **Animasi Segarkan (`RefreshButton`) & Mikro-Interaksi**: Tombol `Segarkan`, `Pindai Saluran WA`, dan `Cek Ulang` kini memutar ikon secara halus selama minimal 520ms lalu berubah ke tanda centang hijau konfirmasi. Ditambahkan juga animasi masuk bertahap (*staggered entrance*) dan aliran sinyal live pada panel **Alur Relay**.

### Perbaikan Perangkat WhatsApp
- **Identitas Perangkat Desktop (`Relayhub mocasus`)**: Konfigurasi `DEVICE_BROWSER` di adapter Baileys diubah ke `['Relayhub mocasus', 'Desktop', '1.2.0']` (`PlatformType.DESKTOP`) sehingga WhatsApp langsung menampilkan `Relayhub mocasus` tanpa membungkusnya di dalam `Google Chrome (...)`.
- **Bantuan QR Modal**: Ditambahkan tombol 1-klik **Salin `Relayhub mocasus`** dan panduan singkat apabila aplikasi WhatsApp Business di HP menampilkan layar opsional "Beri nama perangkat".

---

## v1.1.0 — 2026-12-06

### Fitur Baru
- **Logo Platform Resmi (`PlatformIcon`)**: Ikon SVG resmi untuk X, WhatsApp, Telegram, Discord, dan RSS di seluruh navbar, pipeline, sumber, tujuan, dan rute.
- **Bulk Import Akun X (`POST /api/sources/bulk`)**: Impor hingga 100 akun X sekaligus (per baris atau pisah koma), deduplikasi otomatis, baseline seeding bertahap (jeda 2,5 detik per akun agar aman dari rate-limit), serta opsi otomatis membuat route ke satu tujuan.
- **Edit Route & Aturan Kompleks (`RouteFilters`)**:
  - Edit route yang sudah berjalan tanpa menghapus dan membuat ulang.
  - Filter jenis media (`Semua`, `Khusus Foto`, `Khusus Video`), lewati quote tweet (`skipQuotes`), batas panjang karakter min/maks, serta filter `Regex Wajib` & `Regex Blokir`.
  - Transformasi teks otomatis: hapus tautan URL di isi teks (`stripUrls`) dan **Find & Replace** (`lama => baru`) dengan pratinjau langsung.
  - **Quiet Hours** (termasuk rentang lintas malam seperti `23:00` – `06:00`) yang menunda pengiriman hingga jam tenang selesai.
- **Diagnostik Sistem (`GET /api/diagnostics`)**: Endpoint dan panel Settings untuk memeriksa versi runtime, uptime, status WhatsApp, validitas format Cookie X (`auth_token` & `ct0`), serta daftar error sumber aktif.

### Perbaikan & Ketahanan
- **Perbaikan Auth Cookie X (`rettiwt-api` v7)**: Format cookie dinormalisasi menjadi `auth_token=...;ct0=...;twid=u%3D0;` tanpa spasi setelah titik koma dan otomatis membersihkan tanda kutip/spasi berlebih untuk menghilangkan error `Invalid authentication data` dan `403 CSRF mismatch`.
- **Guard Timeout & Auto-Retry**: Guard timeout 15 detik pada query MEX Baileys serta retry otomatis 1x (450ms) dan pesan error ramah bahasa Indonesia di klien API untuk mencegah error `Failed to fetch`.

---

## v1.0.0 — 2026-12-06

### Rilis Awal
- **Engine Auto-Post Self-Hosted**: Backend TypeScript + Express + Node.js built-in SQLite (`node:sqlite`) dengan poller sumber, mesin filter/template, antrean persisten dengan retry backoff, dan jeda anti-spam.
- **Multi-Sumber & Multi-Tujuan**: Mendukung sumber akun X (`rettiwt-api` Guest & Cookie 1x paste) dan RSS/Atom Feed; tujuan Saluran WhatsApp (`@newsletter` via Baileys lokal tanpa Docker maupun WAHA HTTP), Telegram Bot Channel, dan Discord Webhook.
- **Auto-Discovery Saluran WhatsApp**: Pemindaian otomatis daftar Saluran WA di mana akun kamu menjadi Owner/Admin melalui query MEX GraphQL WhatsApp.
- **Mode Operasi & Dashboard Minimal**: Mode `Autopilot`, `Kurasi (Draft)`, dan `Standby (Jeda)` dengan tema gelap True-Black Minimal dan tema terang, logo kustom RelayHub SVG, serta update real-time lewat Server-Sent Events (SSE).
