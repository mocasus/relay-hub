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

function modeLabel(mode: string): string {
  if (mode === 'autopilot') return 'Autopilot';
  if (mode === 'review') return 'Kurasi (Draft)';
  return 'Standby (Jeda)';
}

export function formatMainMenu(params: {
  config: WaBotConfig;
  role: WaBotRole;
  senderPhone: string;
  overview: OverviewResponse;
}): string {
  const { config, role, senderPhone, overview } = params;
  const p = config.prefix;
  const isOwner = role === 'owner';
  const roleBadge = isOwner ? '👑 Owner' : '👤 User';

  const lines: string[] = [
    `╭─ *RELAYHUB BOT* \`v2.3\` ──────────`,
    `│ ● Mode: *${modeLabel(overview.relayMode)}*  ·  WA: *${overview.whatsapp.status}*`,
    `│ ${roleBadge} (\`${maskPhoneShort(senderPhone)}\`) · Auto-DL: *${config.autoDownloadLinks ? 'ON' : 'OFF'}*`,
    `╰─────────────────────────────────`,
    '',
  ];

  if (config.modules.downloader) {
    lines.push('> *📥 DOWNLOADER & AUDIO*');
    lines.push(`├ \`${p}dl <link>\` — Unduh TikTok / X / IG / YT`);
    lines.push(`├ \`${p}mp3 <link>\` — Ekstrak audio MP3 (bisa reply video)`);
    if (config.autoDownloadLinks) {
      lines.push(`└ _Tip: kirim link langsung → otomatis terunduh!_`);
    }
    lines.push('');
  }

  if (config.modules.stickers) {
    lines.push('> *🎨 STIKER & MEDIA STUDIO*');
    lines.push(`├ \`${p}s\` / \`${p}sticker\` — Foto/video ≤8dtk → Stiker WA`);
    lines.push(`├ \`${p}brat <teks>\` — Bikin stiker teks estetik`);
    lines.push(`├ \`${p}toimg\` — Reply stiker → gambar PNG`);
    lines.push(`└ \`${p}wm [teks]\` — Reply media → tempel watermark`);
    lines.push('');
  }

  if (config.modules.phoneLookup) {
    lines.push('> *🛡️ CEK NOMOR & INTEL*');
    lines.push(`├ \`${p}cek <nomor>\` — Cek WA, operator, skor & tag`);
    if (isOwner) {
      lines.push(`└ \`${p}tag <nomor> <label>\` — Simpan tag lokal`);
    }
    lines.push('');
  }

  if (isOwner && config.modules.relayControl) {
    lines.push('> *⚡ KENDALI RELAYHUB (OWNER)*');
    lines.push(`├ \`${p}status\` · \`${p}health\` · \`${p}analytics\``);
    lines.push(`├ \`${p}mode <auto|kurasi|jeda>\` — Ganti mode`);
    lines.push(`├ \`${p}draft\` · \`${p}queue [failed]\` · \`${p}preview <id>\``);
    lines.push(`├ \`${p}approve <id|all>\` · \`${p}skip <id>\` · \`${p}retry <id>\``);
    lines.push(`├ \`${p}sync [nama|all]\` · \`${p}sources\``);
    lines.push(`└ \`${p}post <teks>\` — Broadcast cepat (bisa + media)`);
    lines.push('');
  }

  if (isOwner) {
    lines.push('> *👑 ADMIN & GRUP*');
    lines.push(`├ \`${p}owner list|add|del <no>\` · \`${p}user list|add|del <no>\``);
    lines.push(`├ \`${p}group allow|deny|list\` · \`${p}hidetag <teks>\``);
    lines.push(`└ \`${p}bot on|off\` · \`${p}ping\``);
    lines.push('');
  } else {
    lines.push(`> *⚙️ LAINNYA*`);
    lines.push(`└ \`${p}ping\` · \`${p}help <perintah>\``);
    lines.push('');
  }

  lines.push(`_Ketik \`${p}help <perintah>\` untuk contoh penggunaan._`);
  return lines.join('\n').trim();
}

export function formatCategoryGuide(category: string, prefix: string, isOwner: boolean): string {
  const p = prefix;
  switch (category) {
    case 'downloader':
    case 'dl':
      return [
        `*📥 PANDUAN DOWNLOADER*`,
        '',
        `• \`${p}dl <link>\` — Unduh video/foto dari TikTok (tanpa WM), X/Twitter, Instagram, atau YouTube.`,
        `• \`${p}mp3 <link>\` — Ambil audionya saja dalam format MP3.`,
        `• *Reply video* dengan \`${p}mp3\` — Ubah video WA menjadi file audio MP3.`,
        `• *Auto-Download*: cukup kirim link TikTok / X / IG / YT langsung di chat, bot otomatis memproses.`,
      ].join('\n');
    case 'sticker':
    case 'stickers':
    case 'stiker':
    case 'media':
      return [
        `*🎨 PANDUAN STIKER & MEDIA*`,
        '',
        `• Kirim/reply foto atau video pendek (maks 8 detik) dengan \`${p}s\``,
        `• Custom nama pack: \`${p}s NamaPack | NamaAuthor\``,
        `• \`${p}brat <teks>\` — Bikin stiker teks estetik instan.`,
        `• \`${p}toimg\` — Reply stiker untuk mengubahnya jadi foto PNG.`,
        `• \`${p}wm [teks]\` — Reply foto/video untuk menempelkan watermark RelayHub.`,
      ].join('\n');
    case 'lookup':
    case 'cek':
    case 'intel':
      return [
        `*🛡️ PANDUAN CEK NOMOR*`,
        '',
        `• \`${p}cek 08118165165\` — Cek status WhatsApp, operator, bio, skor kepercayaan, auto-tag, & foto profil publik.`,
        ...(isOwner
          ? [`• \`${p}tag 08123456789 Kurir JNE courier\` — Simpan tag ke buku tag RelayHub.`]
          : []),
      ].join('\n');
    case 'relay':
    case 'engine':
    case 'admin':
      if (!isOwner) return '🔒 Menu ini khusus Owner RelayHub.';
      return [
        `*⚡ PANDUAN KENDALI RELAYHUB*`,
        '',
        `• \`${p}status\` — Ringkasan live engine & antrean.`,
        `• \`${p}mode\` — Ganti mode (Autopilot / Kurasi / Standby).`,
        `• \`${p}draft\` / \`${p}queue failed\` — Lihat antrean beserta kode ID pendek.`,
        `• \`${p}preview <id>\` — Lihat isi + media (bisa langsung *reply* pesan preview pakai \`${p}approve\`, \`${p}skip\`, atau \`${p}edit teks baru\`).`,
        `• \`${p}sync all\` — Tarik post baru dari semua source aktif.`,
        `• \`${p}post <teks>\` — Broadcast cepat (bisa kirim foto/video dengan caption \`${p}post ...\`).`,
      ].join('\n');
    default:
      return `Kategori \`${category}\` tidak ditemukan. Coba: \`${p}menu dl\`, \`${p}menu stiker\`, \`${p}menu cek\`, atau \`${p}menu relay\`.`;
  }
}

export function formatStatusCard(overview: OverviewResponse, botEnabled: boolean, mediaActive: number): string {
  const c = overview.counts;
  return [
    `╭─ *📊 STATUS RELAYHUB* ───────────`,
    `│ ● Mode: *${modeLabel(overview.relayMode)}*`,
    `│ ● Bot WA: *${botEnabled ? 'AKTIF' : 'JEDA'}*  ·  Media Job: \`${mediaActive}/2\``,
    `│ ● WhatsApp: *${overview.whatsapp.status}*${overview.whatsapp.phone ? ` (\`+${overview.whatsapp.phone}\`)` : ''}`,
    `│ ● X Cookie: *${overview.xAuth.configured ? 'TERPASANG' : 'GUEST'}*`,
    `╰─────────────────────────────────`,
    '',
    `> *RINGKASAN PIPELINE*`,
    `├ Sources: *${c.activeSources}* aktif / ${c.sources} total`,
    `├ Destinations: *${c.destinations}* · Routes: *${c.routes}*`,
    `├ Terkirim 24j: *${c.delivered24h}*`,
    `└ Antrean: *${c.drafts}* Draft · *${c.pending}* Pending · *${c.failed}* Gagal`,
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
      .slice(0, 72);
    const mediaCount = d.item?.media?.length ?? 0;
    lines.push(
      `${idx + 1}. [\`${shortId}\`] *${d.status}* · ${d.sourceName ?? 'Source'} → ${d.destinationName ?? 'Tujuan'}`
    );
    lines.push(`   _${snippet}${snippet.length >= 72 ? '…' : ''}_${mediaCount > 0 ? ` 📎${mediaCount}` : ''}`);
  });
  lines.push('');
  lines.push(`_Pakai \`${prefix}preview <id>\`, \`${prefix}approve <id>\`, atau \`${prefix}skip <id>\`._`);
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
    `╭─ *🛡️ CEK NOMOR* ────────────────`,
    ...(res.displayName ? [`│ 👤 *${res.displayName}*`] : []),
    `│ 📞 \`${res.formatted}\` (${res.country.name})`,
    `│ 📡 ${res.carrier.name} · \`${res.carrier.lineType}\``,
    `│ 💬 WhatsApp: *${waStatus}*`,
    `│ ${riskIcon} Kepercayaan: *${res.risk.trustScore}/100*`,
    `╰─────────────────────────────────`,
  ];

  if (res.whatsapp.pushName && res.whatsapp.pushName !== res.displayName) {
    lines.push(`• PushName: *${res.whatsapp.pushName}*`);
  }
  if (res.whatsapp.about) {
    lines.push(`• Bio WA: _${res.whatsapp.about.slice(0, 140)}_`);
  }
  if (res.whatsapp.businessProfile?.category) {
    lines.push(`• Kategori Biz: ${res.whatsapp.businessProfile.category}`);
  }
  if (res.whatsapp.sharedGroups && res.whatsapp.sharedGroups.length > 0) {
    lines.push(`• Grup Bersama: ${res.whatsapp.sharedGroups.slice(0, 4).join(', ')}`);
  }

  const allTags = [
    ...(res.autoTags ?? []).map((t) => `#${t.label}`),
    ...(res.tagSummary ?? []).map((t) => `#${t.label}${t.count > 1 ? `(${t.count})` : ''}`),
  ];
  if (allTags.length > 0) {
    lines.push('');
    lines.push(`> *TAG TERDETEKSI*`);
    lines.push(allTags.slice(0, 10).join('  '));
  }

  if (res.risk.signals.length > 0) {
    lines.push('');
    lines.push(`> *SINYAL*`);
    for (const sig of res.risk.signals.slice(0, 4)) {
      lines.push(`· ${sig}`);
    }
  }

  return lines.join('\n');
}
