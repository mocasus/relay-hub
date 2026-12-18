import type {
  DeliveryRecord,
  OverviewResponse,
  PhoneLookupResult,
  WaBotConfig,
} from '../../../shared/types.js';
import type { WaBotRole } from './access.js';

function maskPhoneShort(phone: string): string {
  const d = phone.replace(/\D/g, '');
  if (d.length <= 6) return d;
  return `${d.slice(0, 4)}•••${d.slice(-4)}`;
}

export function modeLabel(mode: string): string {
  if (mode === 'autopilot') return 'Autopilot';
  if (mode === 'review') return 'Kurasi (Draft)';
  return 'Standby (Jeda)';
}

/**
 * Clean, spacious, mobile-first menu header used as the body of the
 * Interactive Button / List Menu (zero long ASCII lines that wrap on phones).
 */
export function formatCompactMenuBody(params: {
  config: WaBotConfig;
  role: WaBotRole;
  senderPhone: string;
  overview: OverviewResponse;
}): string {
  const { config, role, senderPhone, overview } = params;
  const isOwner = role === 'owner';
  const c = overview.counts;

  const lines = [
    `Halo, *${isOwner ? 'Owner' : 'User'}* (\`${maskPhoneShort(senderPhone)}\`) 👋`,
    '',
    `• *Mode* : ${modeLabel(overview.relayMode)}`,
    `• *WhatsApp* : ${overview.whatsapp.status === 'CONNECTED' ? 'Terhubung ✅' : overview.whatsapp.status}`,
    `• *Auto-DL* : ${config.autoDownloadLinks ? 'Aktif (kirim link langsung)' : 'Nonaktif'}`,
  ];

  if (isOwner) {
    lines.push(
      `• *Antrean* : ${c.drafts} Draft · ${c.pending} Pending · ${c.failed} Gagal`
    );
  }

  lines.push('');
  lines.push(`Ketuk *Buka Daftar Menu* atau tombol cepat di bawah.`);
  return lines.join('\n');
}

/** Clean, spacious text fallback menu (used when Interactive Buttons are disabled or fail) */
export function formatMainMenu(params: {
  config: WaBotConfig;
  role: WaBotRole;
  senderPhone: string;
  overview: OverviewResponse;
}): string {
  const { config, role, senderPhone, overview } = params;
  const p = config.prefix;
  const isOwner = role === 'owner';

  const lines: string[] = [
    `*RELAYHUB BOT* · \`v2.3\``,
    `${isOwner ? '👑 Owner' : '👤 User'} (\`${maskPhoneShort(senderPhone)}\`) · Mode: *${modeLabel(overview.relayMode)}*`,
    '',
  ];

  if (config.modules.downloader) {
    lines.push(`*📥 Downloader & Audio*`);
    lines.push(`• \`${p}dl <link>\` — TikTok No-WM, X, IG, YT`);
    lines.push(`• \`${p}mp3 <link>\` — Ekstrak audio MP3`);
    if (config.autoDownloadLinks) {
      lines.push(`  _Kirim link langsung → otomatis unduh_`);
    }
    lines.push('');
  }

  if (config.modules.stickers) {
    lines.push(`*🎨 Stiker & Media Studio*`);
    lines.push(`• \`${p}s\` — Foto / video ≤8 dtk jadi Stiker`);
    lines.push(`• \`${p}brat <teks>\` · \`${p}qc <teks>\` — Stiker teks & quote chat`);
    lines.push(`• \`${p}smeme atas | bawah\` — Stiker meme dari foto`);
    lines.push(`• \`${p}hd\` · \`${p}kompres\` · \`${p}wm [teks]\` — Perjelas / kecilkan / WM`);
    lines.push(`• \`${p}toimg\` · \`${p}tovn\` · \`${p}swm pack | author\` · \`${p}rvo\``);
    lines.push('');
  }

  lines.push(`*🧰 Utilitas, Cari & Pengingat*`);
  lines.push(`• \`${p}cari <kata kunci>\` · \`${p}wiki <topik>\` — Pencarian web & Wikipedia`);
  lines.push(`• \`${p}tr [kode] <teks>\` — Terjemah cepat (bisa reply pesan)`);
  lines.push(`• \`${p}cuaca <kota>\` · \`${p}gempa\` — Cuaca & info gempa BMKG`);
  lines.push(`• \`${p}kurs 100 USD IDR\` · \`${p}calc <hitung>\` — Kurs & kalkulator`);
  lines.push(`• \`${p}qr <teks>\` · \`${p}short <url>\` · \`${p}ingat 15m <pesan>\` · \`${p}note\``);
  lines.push('');

  if (config.modules.phoneLookup) {
    lines.push(`*🛡️ Cek Nomor*`);
    lines.push(`• \`${p}cek <nomor>\` — Cek WA, operator & skor`);
    if (isOwner) {
      lines.push(`• \`${p}tag <nomor> <label>\` — Simpan tag`);
    }
    lines.push('');
  }

  if (isOwner && config.modules.relayControl) {
    lines.push(`*⚡ Kendali RelayHub*`);
    lines.push(`• \`${p}status\` · \`${p}health\` · \`${p}analytics\``);
    lines.push(`• \`${p}mode\` — Ganti Auto / Kurasi / Jeda`);
    lines.push(`• \`${p}draft\` · \`${p}queue failed\` · \`${p}preview <id>\``);
    lines.push(`• \`${p}approve <id|all>\` · \`${p}skip <id>\` · \`${p}retry <id>\``);
    lines.push(`• \`${p}sync all\` · \`${p}sources\` · \`${p}post <teks>\``);
    lines.push('');
  }

  if (isOwner) {
    lines.push(`*👑 Admin, DM X & Bridge*`);
    lines.push(`• \`${p}dm\` · \`${p}dm 1\` · \`${p}balas 1/@user <pesan>\` — Baca & balas DM X`);
    lines.push(`• \`${p}xbridge\` · \`${p}xbridge on|off|mute|dnd|test\` — Bridge DM X → WA`);
    lines.push(`• \`${p}xchat pin <PIN>\` — Buka kunci DM XChat E2EE`);
    lines.push(`• \`${p}owner\` · \`${p}user\` · \`${p}group\` · \`${p}hidetag\``);
    lines.push(`• \`${p}bot on|off\` · \`${p}ping\``);
    lines.push('');
  }

  lines.push(`_Ketik \`${p}menu dl\`, \`${p}menu stiker\`, \`${p}menu util\`, \`${p}menu cek\`, atau \`${p}menu relay\` untuk panduan._`);
  return lines.join('\n').trim();
}

export function formatCategoryGuide(category: string, prefix: string, isOwner: boolean): string {
  const p = prefix;
  switch (category) {
    case 'downloader':
    case 'dl':
    case 'mp3':
      return [
        `*📥 Downloader & Audio MP3*`,
        '',
        `*1. Unduh Video / Foto*`,
        `Ketik \`${p}dl <link>\``,
        `_Mendukung TikTok (tanpa WM), X/Twitter, Instagram, YouTube._`,
        '',
        `*2. Auto-Download*`,
        `Cukup kirim link langsung di chat tanpa perintah, bot otomatis mengunduh.`,
        '',
        `*3. Ekstrak Audio MP3*`,
        `Ketik \`${p}mp3 <link>\` atau *reply video* di WhatsApp dengan \`${p}mp3\`.`,
      ].join('\n');

    case 'sticker':
    case 'stickers':
    case 'stiker':
    case 'media':
      return [
        `*🎨 Stiker & Media Studio*`,
        '',
        `*1. Stiker Foto, Video & Teks*`,
        `• Kirim/reply foto/video → \`${p}s [Pack | Author]\``,
        `• Stiker teks brat → \`${p}brat santai dulu ngab\``,
        `• Stiker quote chat → \`${p}qc <teks>\` (atau reply pesan orang)`,
        `• Stiker meme → reply foto \`${p}smeme ATAS | BAWAH\``,
        `• Ganti nama pack stiker → reply stiker \`${p}swm Pack | Author\``,
        '',
        `*2. Pengolah Foto, Video & Audio*`,
        `• Perjelas foto buram → reply foto \`${p}hd\``,
        `• Kompres foto/video → reply media \`${p}kompres\``,
        `• Ubah audio/video ke Voice Note → reply media \`${p}tovn\``,
        `• Stiker ke PNG → reply stiker \`${p}toimg\``,
        `• Tempel watermark → reply media \`${p}wm [teks]\``,
        `• Buka media sekali-lihat → reply view-once \`${p}rvo\``,
      ].join('\n');

    case 'util':
    case 'utils':
    case 'tools':
    case 'alat':
    case 'info':
      return [
        `*🧰 Utilitas, Info & Pengingat*`,
        '',
        `*1. Pencarian, Bahasa & Pengetahuan*`,
        `• \`${p}cari <kata kunci>\` — Cari info & link di web langsung dari WA`,
        `• \`${p}tr [kode] <teks>\` — Terjemah (default ke ID, contoh \`${p}tr en Halo\` atau reply pesan)`,
        `• \`${p}wiki <topik>\` — Ringkasan Wikipedia instan`,
        '',
        `*2. Cuaca, BMKG & Keuangan*`,
        `• \`${p}cuaca <kota>\` — Cuaca live & prakiraan 3 hari`,
        `• \`${p}gempa\` — Info gempa terkini resmi BMKG + peta`,
        `• \`${p}kurs 100 USD IDR\` — Konversi mata uang realtime`,
        `• \`${p}calc (250000 * 1.11) / 3\` — Kalkulator cepat & persen`,
        '',
        `*3. Link, QR, Pengingat & Catatan*`,
        `• \`${p}qr <teks/link>\` — Buat gambar QR Code HD`,
        `• \`${p}short <url>\` — Perpendek link panjang`,
        `• \`${p}ingat 15m <pesan>\` / \`${p}ingat list\` / \`${p}ingat del 1\``,
        `• \`${p}note <catatan>\` / \`${p}note list\` / \`${p}note del 1\``,
      ].join('\n');

    case 'lookup':
    case 'cek':
    case 'intel':
      return [
        `*🛡️ Cek Nomor & Intel*`,
        '',
        `*1. Cek Identitas Nomor*`,
        `Ketik \`${p}cek 08118165165\``,
        `_Menampilkan status WA, operator, bio, skor kepercayaan, auto-tag, grup bersama & foto profil publik._`,
        ...(isOwner
          ? [
              '',
              `*2. Simpan Tag Kontak*`,
              `Ketik \`${p}tag 08123456789 Kurir JNE courier\``,
            ]
          : []),
      ].join('\n');

    case 'relay':
    case 'engine':
      if (!isOwner) return '🔒 Menu ini khusus Owner RelayHub.';
      return [
        `*⚡ Kendali RelayHub (Owner)*`,
        '',
        `• \`${p}status\` — Ringkasan live & antrean`,
        `• \`${p}health\` — Cek X Cookie, WA, FFmpeg & yt-dlp`,
        `• \`${p}analytics 7d\` — Statistik terkirim vs gagal`,
        `• \`${p}mode\` — Ganti Autopilot / Kurasi / Standby`,
        `• \`${p}draft\` / \`${p}queue failed\` — Lihat antrean`,
        `• \`${p}preview <id>\` — Lihat isi + tombol Approve/Skip`,
        `• \`${p}sync all\` — Tarik post baru sekarang`,
        `• \`${p}post <teks>\` — Broadcast cepat (bisa + foto/video)`,
      ].join('\n');

    case 'admin':
    case 'owner':
    case 'group':
      if (!isOwner) return '🔒 Menu ini khusus Owner RelayHub.';
      return [
        `*👑 Admin, DM X & Allowlist Grup*`,
        '',
        `• \`${p}dm\` — Lihat 8 inbox DM X terbaru`,
        `• \`${p}dm <1-8>\` — Baca isi percakapan DM X #N`,
        `• \`${p}balas <1-8 | @username> <pesan>\` — Balas DM X langsung dari WA`,
        `• \`${p}wadm\` / \`${p}wabalas <no|08xxx> <pesan>\` — Inbox & balas DM WA`,
        `• \`${p}owner list\` / \`${p}owner add 08xxx\` / \`${p}owner del 08xxx\``,
        `• \`${p}user list\` / \`${p}user add 08xxx Nama\` / \`${p}user del 08xxx\``,
        `• \`${p}group allow\` — Izinkan bot aktif di grup ini`,
        `• \`${p}group deny\` — Nonaktifkan bot di grup ini`,
        `• \`${p}group list\` — Lihat semua grup yang diizinkan`,
        `• \`${p}hidetag <pesan>\` — Mention semua anggota grup`,
        `• \`${p}bot on\` / \`${p}bot off\` — Nyalakan/jedakan bot`,
      ].join('\n');

    default:
      return `Kategori \`${category}\` tidak ditemukan.\nCoba: \`${p}menu dl\`, \`${p}menu stiker\`, \`${p}menu util\`, \`${p}menu cek\`, \`${p}menu relay\`, atau \`${p}menu admin\`.`;
  }
}

export function formatStatusCard(overview: OverviewResponse, botEnabled: boolean, mediaActive: number): string {
  const c = overview.counts;
  return [
    `*📊 Status RelayHub*`,
    '',
    `• *Mode* : ${modeLabel(overview.relayMode)}`,
    `• *Bot WA* : ${botEnabled ? 'Aktif ✅' : 'Dijeda ⏸️'}  (Media Job: \`${mediaActive}/2\`)`,
    `• *WhatsApp* : ${overview.whatsapp.status}${overview.whatsapp.phone ? ` (\`+${overview.whatsapp.phone}\`)` : ''}`,
    `• *X Cookie* : ${overview.xAuth.configured ? 'Terpasang ✅' : 'Guest Mode'}`,
    '',
    `*Pipeline & Antrean*`,
    `• Sources : *${c.activeSources}* aktif / ${c.sources} total`,
    `• Destinations : *${c.destinations}*  ·  Routes : *${c.routes}*`,
    `• Terkirim 24j : *${c.delivered24h}*`,
    `• Antrean : *${c.drafts}* Draft · *${c.pending}* Pending · *${c.failed}* Gagal`,
  ].join('\n');
}

export function formatDeliveriesList(
  title: string,
  items: DeliveryRecord[],
  prefix: string
): string {
  if (items.length === 0) {
    return `*${title}*\n\n✨ Kosong — tidak ada item saat ini.`;
  }
  const lines = [`*${title}* (${items.length})`, ''];
  items.slice(0, 8).forEach((d, idx) => {
    const shortId = d.id.slice(0, 6);
    const snippet = (d.renderedText || d.item?.text || '(tanpa teks)')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 68);
    const mediaCount = d.item?.media?.length ?? 0;
    lines.push(
      `*${idx + 1}.* \`${shortId}\` · *${d.status}* · ${d.sourceName ?? 'Source'} → ${d.destinationName ?? 'Tujuan'}`
    );
    lines.push(`   _${snippet}${snippet.length >= 68 ? '…' : ''}_${mediaCount > 0 ? ` 📎${mediaCount}` : ''}`);
  });
  lines.push('');
  lines.push(`_Ketik \`${prefix}preview <id>\`, \`${prefix}approve <id>\`, atau \`${prefix}skip <id>\`._`);
  return lines.join('\n');
}

export function formatPhoneLookupCard(res: PhoneLookupResult): string {
  const riskIcon =
    res.risk.level === 'safe'
      ? '🟢'
      : res.risk.level === 'danger'
        ? '🔴'
        : res.risk.level === 'caution'
          ? '🟡'
          : '⚪';
  const waStatus = !res.whatsapp.checked
    ? 'Tidak dicek'
    : res.whatsapp.registered
      ? res.whatsapp.isBusiness
        ? 'Aktif (WA Business)'
        : 'Aktif'
      : 'Tidak terdaftar';

  const lines = [
    `*🛡️ Hasil Cek Nomor*`,
    ...(res.displayName ? [`*${res.displayName}*`] : []),
    '',
    `• *Nomor* : \`${res.formatted}\` (${res.country.name})`,
    `• *Operator* : ${res.carrier.name} (\`${res.carrier.lineType}\`)`,
    `• *WhatsApp* : ${waStatus}`,
    `• *Skor* : ${riskIcon} *${res.risk.trustScore}/100*`,
  ];

  if (res.whatsapp.pushName && res.whatsapp.pushName !== res.displayName) {
    lines.push(`• *PushName* : ${res.whatsapp.pushName}`);
  }
  if (res.whatsapp.about) {
    lines.push(`• *Bio WA* : _${res.whatsapp.about.slice(0, 140)}_`);
  }
  if (res.whatsapp.businessProfile?.category) {
    lines.push(`• *Bisnis* : ${res.whatsapp.businessProfile.category}`);
  }
  if (res.whatsapp.sharedGroups && res.whatsapp.sharedGroups.length > 0) {
    lines.push(`• *Grup Bersama* : ${res.whatsapp.sharedGroups.slice(0, 4).join(', ')}`);
  }

  const allTags = [
    ...(res.autoTags ?? []).map((t) => `#${t.label}`),
    ...(res.tagSummary ?? []).map((t) => `#${t.label}${t.count > 1 ? `(${t.count})` : ''}`),
  ];
  if (allTags.length > 0) {
    lines.push('');
    lines.push(`*Tag Terdeteksi*`);
    lines.push(allTags.slice(0, 10).join('  '));
  }

  if (res.risk.signals.length > 0) {
    lines.push('');
    lines.push(`*Sinyal Analisis*`);
    for (const sig of res.risk.signals.slice(0, 4)) {
      lines.push(`• ${sig}`);
    }
  }

  return lines.join('\n');
}
