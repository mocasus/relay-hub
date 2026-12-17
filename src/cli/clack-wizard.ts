import * as p from '@clack/prompts';
import type {
  DestinationConfig,
  DestinationType,
  RelayMode,
  SourceConfig,
  SourceType,
} from '../shared/types.js';
import { envConfig } from '../server/config.js';
import { getIntFlag, getStringFlag, type ParsedArgs } from './args.js';
import { resolveDefaultDataDir } from './config.js';
import { getDaemonStatus, readDaemonLogs, startDaemon, stopDaemon } from './daemon.js';
import { ansi, formatKeyValue, formatModeBadge, formatStatusBadge } from './format.js';
import { pickPrimaryBrowserUrl } from './network.js';
import type { RuntimeHandle } from './runtime.js';
import type { CommandContext } from './commands/index.js';
import {
  ClackCancelError,
  ensureClackAuth,
  formatClackIntroTitle,
  unwrapPrompt,
  validateBroadcastText,
  validateGitHubRepo,
  validateHandleInput,
  validateHttpUrl,
  validateIntervalSeconds,
  validateRequiredText,
  validateWhatsAppTarget,
  withClackSpinner,
} from './clack-ui.js';

const SOURCE_TYPE_OPTIONS: Array<{ value: SourceType; label: string; hint: string }> = [
  { value: 'x', label: 'X / Twitter', hint: 'Monitor tweet & media dari akun @handle' },
  { value: 'rss', label: 'RSS / Atom Feed', hint: 'Portal berita, blog, atau newsletter' },
  { value: 'youtube', label: 'YouTube Channel', hint: 'Video & shorts terbaru dari @channel' },
  { value: 'telegram-public', label: 'Telegram Public Channel', hint: 'Post dari channel publik t.me/...' },
  { value: 'tiktok', label: 'TikTok', hint: 'Video dari @username via bridge' },
  { value: 'instagram', label: 'Instagram', hint: 'Post & reels dari @username' },
  { value: 'threads', label: 'Threads', hint: 'Post terbaru dari @username' },
  { value: 'bluesky', label: 'Bluesky', hint: 'Feed dari handle.bsky.social' },
  { value: 'github-releases', label: 'GitHub Releases', hint: 'Rilis versi baru dari owner/repo' },
  { value: 'webhook', label: 'Inbound Webhook', hint: 'Terima push payload dari integrasi eksternal' },
];

const DEST_TYPE_OPTIONS: Array<{ value: DestinationType; label: string; hint: string }> = [
  { value: 'whatsapp-channel', label: 'WhatsApp Channel', hint: 'Saluran WA (@newsletter / link invite)' },
  { value: 'whatsapp-group', label: 'WhatsApp Group', hint: 'Grup WA (@g.us)' },
  { value: 'telegram', label: 'Telegram Bot', hint: 'Channel / Group via Bot Token + Chat ID' },
  { value: 'discord', label: 'Discord Webhook', hint: 'Channel Discord via Incoming Webhook URL' },
  { value: 'webhook-out', label: 'Outbound Webhook', hint: 'Kirim JSON HTTP POST ke endpoint kustom' },
];

function buildSourceConfigFromWizard(type: SourceType, target: string): SourceConfig {
  const clean = target.trim();
  switch (type) {
    case 'x':
      return { username: clean.replace(/^@+/, '') };
    case 'rss':
      return { feedUrl: clean };
    case 'youtube':
      return { channelInput: clean };
    case 'telegram-public':
      return { channelUsername: clean.replace(/^@+/, '') };
    case 'bluesky':
      return { handle: clean.replace(/^@+/, '') };
    case 'instagram':
    case 'tiktok':
    case 'threads':
      return { username: clean.replace(/^@+/, '') };
    case 'github-releases':
      return { repo: clean };
    case 'webhook':
      return { defaultAuthor: clean || 'Webhook' };
  }
}

export async function runInteractiveSourceAdd(rt: RuntimeHandle, color: boolean): Promise<boolean> {
  const s = ansi(color);
  const type = unwrapPrompt(
    await p.select<SourceType>({
      message: 'Pilih platform sumber konten',
      options: SOURCE_TYPE_OPTIONS,
    })
  );

  let target = '';
  if (type === 'rss') {
    target = unwrapPrompt(
      await p.text({
        message: 'Masukkan URL RSS / Atom feed',
        placeholder: 'https://example.com/feed.xml',
        validate: (v) => validateHttpUrl(v, 'Feed URL'),
      })
    ).trim();
  } else if (type === 'github-releases') {
    target = unwrapPrompt(
      await p.text({
        message: 'Masukkan repositori GitHub',
        placeholder: 'vercel/next.js',
        validate: validateGitHubRepo,
      })
    ).trim();
  } else if (type === 'youtube') {
    target = unwrapPrompt(
      await p.text({
        message: 'Masukkan @handle, Channel ID, atau URL YouTube',
        placeholder: '@mkbhd',
        validate: (v) => validateRequiredText(v, 'Channel YouTube'),
      })
    ).trim();
  } else if (type === 'webhook') {
    target = unwrapPrompt(
      await p.text({
        message: 'Nama penulis default untuk inbound webhook (opsional)',
        placeholder: 'Automation Bot',
        defaultValue: 'Webhook',
      })
    ).trim();
  } else {
    target = unwrapPrompt(
      await p.text({
        message: `Masukkan handle akun (${type})`,
        placeholder: type === 'bluesky' ? 'user.bsky.social' : '@username',
        validate: (v) => validateHandleInput(v, 'Handle'),
      })
    ).trim();
  }

  const label = unwrapPrompt(
    await p.text({
      message: 'Label tampilan sumber (kosongkan untuk otomatis)',
      placeholder: target,
      defaultValue: '',
    })
  ).trim();

  const intervalRaw = unwrapPrompt(
    await p.text({
      message: 'Interval polling (detik)',
      placeholder: '180',
      defaultValue: '180',
      validate: validateIntervalSeconds,
    })
  ).trim();
  const pollIntervalSec = Number(intervalRaw || '180');

  const created = await withClackSpinner(
    true,
    `Membuat sumber ${type} (${target})...`,
    (res) => `Sumber dibuat: ${s.bold(res.source.name)} ${s.muted(`(${res.source.id.slice(0, 10)})`)}`,
    () =>
      rt.client.createSource({
        type,
        name: label || undefined,
        config: buildSourceConfigFromWizard(type, target),
        pollIntervalSec,
      })
  );

  // Offer quick routing right away if destinations exist
  const { destinations } = await rt.client.listDestinations();
  if (destinations.length > 0) {
    const connectNow = unwrapPrompt(
      await p.confirm({
        message: `Hubungkan sumber ini langsung ke tujuan aktif (${destinations.length} tersedia)?`,
        initialValue: true,
      })
    );
    if (connectNow) {
      const destIds = unwrapPrompt(
        await p.multiselect<string>({
          message: 'Pilih tujuan relay untuk sumber ini',
          options: destinations.map((d) => ({
            value: d.id,
            label: d.name,
            hint: d.type,
          })),
          required: true,
        })
      );
      const autoPublish = unwrapPrompt(
        await p.confirm({
          message: 'Terbitkan otomatis (Autopilot) tanpa masuk Draft kurasi?',
          initialValue: true,
        })
      );
      await withClackSpinner(
        true,
        'Membuat route otomatis...',
        (r) => `${r.created.length} route baru aktif (${r.skippedExisting} sudah ada).`,
        () =>
          rt.client.batchCreateRoutes({
            sourceIds: [created.source.id],
            destinationIds: destIds,
            autoPublish,
          })
      );
    }
  } else {
    p.log.info('Belum ada tujuan (destination). Gunakan menu "Tambah Tujuan Baru" untuk mulai merelay.');
  }

  return true;
}

async function runInteractiveCatalogSearch(rt: RuntimeHandle, color: boolean): Promise<void> {
  const s = ansi(color);
  let popularHint = 'ai, crypto, tech, news, gaming';
  try {
    const { topics } = await rt.client.getCatalogTopics();
    if (topics.length > 0) {
      popularHint = topics
        .filter((t) => t.popular)
        .slice(0, 6)
        .map((t) => t.id)
        .join(', ');
    }
  } catch {
    // ignore catalog hint error
  }

  const query = unwrapPrompt(
    await p.text({
      message: `Cari topik di katalog sumber (populer: ${popularHint})`,
      placeholder: 'ai',
      validate: (v) => validateRequiredText(v, 'Kata kunci topik'),
    })
  ).trim();

  const res = await withClackSpinner(
    true,
    `Mencari rekomendasi katalog untuk "${query}"...`,
    (r) => `Ditemukan ${r.recommendations.length} rekomendasi sumber.`,
    () => rt.client.searchCatalog(query, undefined, 15)
  );

  if (res.recommendations.length === 0) {
    p.log.warn(`Tidak ada rekomendasi katalog untuk "${query}".`);
    return;
  }

  const chosenId = unwrapPrompt(
    await p.select<string>({
      message: res.topic
        ? `Pilih sumber dari topik "${res.topic.label}"`
        : `Pilih sumber dari hasil pencarian "${query}"`,
      options: res.recommendations.map((rec) => ({
        value: rec.catalogId,
        label: `${rec.displayName} (@${rec.handle})`,
        hint: `${rec.platform}${rec.verified ? ' · verified' : ''} — ${rec.description.slice(0, 48)}`,
      })),
    })
  );

  await withClackSpinner(
    true,
    'Menambahkan sumber dari katalog...',
    (r) => `Sumber aktif: ${s.bold(r.source.name)} ${s.muted(`(${r.source.type})`)}`,
    () => rt.client.createSourceFromCatalog({ catalogId: chosenId })
  );
}

export async function runInteractiveDestAdd(rt: RuntimeHandle, color: boolean): Promise<boolean> {
  const s = ansi(color);
  const type = unwrapPrompt(
    await p.select<DestinationType>({
      message: 'Pilih platform tujuan pengiriman',
      options: DEST_TYPE_OPTIONS,
    })
  );

  let config: DestinationConfig;
  let defaultName = '';

  if (type === 'whatsapp-channel') {
    const ref = unwrapPrompt(
      await p.text({
        message: 'Masukkan JID Channel (@newsletter) atau link whatsapp.com/channel/...',
        placeholder: '120363000000000000@newsletter',
        validate: (v) => validateWhatsAppTarget(v, 'channel'),
      })
    ).trim();
    defaultName = 'WA Channel';
    config = { channelJid: ref };
  } else if (type === 'whatsapp-group') {
    const jid = unwrapPrompt(
      await p.text({
        message: 'Masukkan JID WhatsApp Group (@g.us)',
        placeholder: '120363000000000000@g.us',
        validate: (v) => validateWhatsAppTarget(v, 'group'),
      })
    ).trim();
    defaultName = 'WA Group';
    config = { groupJid: jid };
  } else if (type === 'telegram') {
    const botToken = unwrapPrompt(
      await p.password({
        message: 'Masukkan Telegram Bot Token (dari @BotFather)',
        validate: (v) => validateRequiredText(v, 'Bot Token'),
      })
    ).trim();
    const chatId = unwrapPrompt(
      await p.text({
        message: 'Masukkan Telegram Chat ID atau @channelusername',
        placeholder: '-1001234567890 atau @namachannel',
        validate: (v) => validateRequiredText(v, 'Chat ID'),
      })
    ).trim();
    defaultName = `Telegram ${chatId}`;
    config = { botToken, chatId };
  } else if (type === 'discord') {
    const webhookUrl = unwrapPrompt(
      await p.text({
        message: 'Masukkan Discord Incoming Webhook URL',
        placeholder: 'https://discord.com/api/webhooks/...',
        validate: (v) => validateHttpUrl(v, 'Discord Webhook URL'),
      })
    ).trim();
    defaultName = 'Discord Channel';
    config = { webhookUrl };
  } else {
    const url = unwrapPrompt(
      await p.text({
        message: 'Masukkan URL Outbound Webhook',
        placeholder: 'https://api.example.com/relay',
        validate: (v) => validateHttpUrl(v, 'Webhook URL'),
      })
    ).trim();
    const secretHeader = unwrapPrompt(
      await p.text({
        message: 'Nama header autentikasi (opsional, Enter untuk lewati)',
        placeholder: 'X-Relay-Secret',
        defaultValue: '',
      })
    ).trim();
    let secretValue: string | undefined;
    if (secretHeader) {
      secretValue = unwrapPrompt(
        await p.password({
          message: `Nilai secret untuk header ${secretHeader}`,
          validate: (v) => validateRequiredText(v, 'Nilai secret'),
        })
      ).trim();
    }
    defaultName = 'Outbound Webhook';
    config = {
      url,
      secretHeader: secretHeader || undefined,
      secretValue,
    };
  }

  const name = unwrapPrompt(
    await p.text({
      message: 'Nama tujuan di RelayHub',
      placeholder: defaultName,
      defaultValue: defaultName,
      validate: (v) => validateRequiredText(v, 'Nama tujuan'),
    })
  ).trim();

  if (type === 'whatsapp-channel') {
    (config as { channelJid: string; channelName?: string }).channelName = name;
  } else if (type === 'whatsapp-group') {
    (config as { groupJid: string; groupName?: string }).groupName = name;
  }

  const created = await withClackSpinner(
    true,
    `Menyimpan tujuan "${name}"...`,
    (r) => `Tujuan dibuat: ${s.bold(r.destination.name)} ${s.muted(`(${r.destination.id.slice(0, 10)})`)}`,
    () =>
      rt.client.createDestination({
        type,
        name,
        config,
      })
  );

  const shouldTest = unwrapPrompt(
    await p.confirm({
      message: 'Kirim pesan uji coba ke tujuan ini sekarang?',
      initialValue: false,
    })
  );
  if (shouldTest) {
    try {
      await withClackSpinner(
        true,
        `Mengirim pesan uji coba ke ${created.destination.name}...`,
        (r) => `Uji kirim berhasil (msgId: ${r.externalMessageId || 'ok'}).`,
        () => rt.client.testDestination(created.destination.id)
      );
    } catch (err) {
      p.log.warn(`Uji kirim gagal: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return true;
}

async function runInteractiveRouteCreate(rt: RuntimeHandle): Promise<void> {
  const [{ sources }, { destinations }] = await Promise.all([
    rt.client.listSources(),
    rt.client.listDestinations(),
  ]);

  if (sources.length === 0) {
    p.log.warn('Belum ada sumber (source). Tambahkan sumber dulu sebelum membuat route.');
    return;
  }
  if (destinations.length === 0) {
    p.log.warn('Belum ada tujuan (destination). Tambahkan tujuan dulu sebelum membuat route.');
    return;
  }

  const sourceIds = unwrapPrompt(
    await p.multiselect<string>({
      message: 'Pilih sumber konten (Space pilih, Enter lanjut)',
      options: sources.map((src) => ({
        value: src.id,
        label: src.name,
        hint: `${src.type} · ${src.enabled ? 'aktif' : 'jeda'}`,
      })),
      required: true,
    })
  );

  const destinationIds = unwrapPrompt(
    await p.multiselect<string>({
      message: 'Pilih tujuan relay',
      options: destinations.map((dest) => ({
        value: dest.id,
        label: dest.name,
        hint: `${dest.type} · ${dest.enabled ? 'aktif' : 'jeda'}`,
      })),
      required: true,
    })
  );

  const autoPublish = unwrapPrompt(
    await p.confirm({
      message: 'Aktifkan Auto-Publish (langsung kirim tanpa kurasi Draft)?',
      initialValue: true,
    })
  );

  const template = unwrapPrompt(
    await p.text({
      message: 'Template caption kustom (kosongkan untuk default "{{text}}")',
      placeholder: '{{text}}\n\nSumber: {{url}}',
      defaultValue: '',
    })
  ).trim();

  await withClackSpinner(
    true,
    'Menyimpan route...',
    (r) => `${r.created.length} route dibuat (${r.skippedExisting} sudah ada dilewati).`,
    () =>
      rt.client.batchCreateRoutes({
        sourceIds,
        destinationIds,
        autoPublish,
        template: template || undefined,
      })
  );
}

async function runInteractiveModeSwitch(rt: RuntimeHandle, color: boolean): Promise<void> {
  const ov = await rt.client.getOverview();
  const nextMode = unwrapPrompt(
    await p.select<RelayMode>({
      message: `Mode saat ini: ${ov.relayMode.toUpperCase()} — pilih mode baru`,
      initialValue: ov.relayMode,
      options: [
        { value: 'autopilot', label: 'AUTOPILOT', hint: 'Terbit otomatis ke semua tujuan aktif' },
        { value: 'review', label: 'KURASI', hint: 'Masuk Draft dulu untuk direview sebelum kirim' },
        { value: 'paused', label: 'STANDBY', hint: 'Jeda polling semua sumber sementara' },
      ],
    })
  );

  await withClackSpinner(
    true,
    `Mengubah mode workspace ke ${nextMode.toUpperCase()}...`,
    (r) => `Mode workspace "${r.workspace.name}" kini ${formatModeBadge(r.workspace.relayMode, color)}`,
    () => rt.client.updateWorkspace(rt.client.getWorkspaceId(), { relayMode: nextMode })
  );
}

export async function runInteractiveCompose(rt: RuntimeHandle): Promise<boolean> {
  const { destinations } = await rt.client.listDestinations();
  if (destinations.length === 0) {
    p.log.warn('Belum ada tujuan (destination) untuk dikirim broadcast. Tambahkan tujuan terlebih dahulu.');
    return false;
  }

  const title = unwrapPrompt(
    await p.text({
      message: 'Judul internal broadcast (opsional)',
      placeholder: 'Pengumuman rilis baru',
      defaultValue: '',
    })
  ).trim();

  const text = unwrapPrompt(
    await p.text({
      message: 'Isi pesan broadcast',
      placeholder: 'Halo semuanya, update terbaru sudah tayang!',
      validate: validateBroadcastText,
    })
  ).trim();

  const destinationIds = unwrapPrompt(
    await p.multiselect<string>({
      message: 'Pilih tujuan broadcast',
      options: destinations.map((d) => ({
        value: d.id,
        label: d.name,
        hint: d.type,
      })),
      required: true,
    })
  );

  const mediaUrl = unwrapPrompt(
    await p.text({
      message: 'URL gambar/video opsional (Enter untuk teks saja)',
      placeholder: 'https://...',
      defaultValue: '',
      validate: (v) => (v && v.trim() ? validateHttpUrl(v, 'Media URL') : undefined),
    })
  ).trim();

  const sendNow = unwrapPrompt(
    await p.confirm({
      message: `Kirim sekarang ke ${destinationIds.length} tujuan?`,
      initialValue: true,
    })
  );

  const res = await withClackSpinner(
    true,
    sendNow ? 'Mengirim broadcast...' : 'Menjadwalkan broadcast...',
    (r) =>
      r.runResult
        ? `Terkirim ke ${r.runResult.sentCount} tujuan${r.runResult.errors.length > 0 ? ` (${r.runResult.errors.length} error)` : ''}.`
        : `Broadcast dijadwalkan (${r.broadcast.id.slice(0, 10)}).`,
    () =>
      rt.client.createBroadcast({
        title: title || undefined,
        text,
        mediaUrl: mediaUrl || undefined,
        destinationIds,
        sendNow,
      })
  );

  if (res.runResult && res.runResult.errors.length > 0) {
    p.note(res.runResult.errors.join('\n'), 'Peringatan Pengiriman');
  }

  return true;
}

async function runInteractiveDaemonPanel(parsed: ParsedArgs, color: boolean): Promise<void> {
  const s = ansi(color);
  const dataDir = resolveDefaultDataDir(getStringFlag(parsed.flags, 'data-dir'));
  const port = getIntFlag(parsed.flags, 'port') ?? envConfig.port;
  const status = await getDaemonStatus(dataDir);

  if (status.running) {
    const displayUrl = status.url?.replace('127.0.0.1', 'localhost') ?? `http://localhost:${port}`;
    const netInfo = pickPrimaryBrowserUrl(port);
    const rows: Array<[string, string]> = [
      ['Status', s.live('● RUNNING')],
      ['PID', String(status.pid ?? '-')],
      ['Local', s.primary(displayUrl)],
      ...(netInfo.endpoint ? [['Network', s.live(netInfo.endpoint.url)] as [string, string]] : []),
      ['Mode', status.guiEnabled ? 'Web GUI + Engine' : 'Headless Engine'],
      ['Log File', s.secondary(status.logPath)],
    ];
    p.note(formatKeyValue(rows, { color }), 'Background Daemon');
  } else {
    p.log.info(`Daemon saat ini ${s.muted('○ STOPPED')} (port target :${port}).`);
  }

  const action = unwrapPrompt(
    await p.select<'start' | 'restart' | 'stop' | 'logs' | 'back'>({
      message: 'Pilih aksi Background Daemon',
      options: status.running
        ? [
            { value: 'restart', label: 'Restart Daemon', hint: 'Muat ulang engine & Web GUI' },
            { value: 'stop', label: 'Hentikan Daemon', hint: `Matikan PID ${status.pid ?? '-'}` },
            { value: 'logs', label: 'Lihat 20 Baris Log Terakhir', hint: status.logPath },
            { value: 'back', label: 'Kembali ke Menu Utama' },
          ]
        : [
            { value: 'start', label: 'Mulai Daemon (Web GUI + Engine)', hint: `Jalan permanen di :${port}` },
            { value: 'logs', label: 'Lihat Log Terakhir', hint: status.logPath },
            { value: 'back', label: 'Kembali ke Menu Utama' },
          ],
    })
  );

  if (action === 'back') return;

  if (action === 'start') {
    const res = await withClackSpinner(
      true,
      `Menyalakan RelayHub daemon di :${port}...`,
      (r) => `Daemon aktif (PID ${r.status.pid ?? '-'}) di http://localhost:${port}`,
      () => startDaemon({ port, dataDir, serveGui: true })
    );
    p.log.success(`Log daemon: ${res.status.logPath}`);
    return;
  }

  if (action === 'restart') {
    await withClackSpinner(
      true,
      'Menghentikan daemon lama...',
      'Daemon lama dihentikan.',
      () => stopDaemon({ dataDir })
    );
    await withClackSpinner(
      true,
      `Menyalakan ulang daemon di :${port}...`,
      (r) => `Daemon aktif kembali (PID ${r.status.pid ?? '-'}).`,
      () => startDaemon({ port, dataDir, serveGui: true })
    );
    return;
  }

  if (action === 'stop') {
    const res = await withClackSpinner(
      true,
      'Menghentikan RelayHub daemon...',
      (r) => (r.stopped ? `Daemon PID ${r.pid} dihentikan.` : 'Daemon tidak berjalan.'),
      () => stopDaemon({ dataDir })
    );
    if (!res.stopped && res.wasRunning) {
      p.log.warn(`Gagal menghentikan PID ${res.pid}.`);
    }
    return;
  }

  if (action === 'logs') {
    const text = readDaemonLogs(dataDir, 20);
    p.note(text || 'Belum ada catatan log daemon.', 'Daemon Logs (20 baris terakhir)');
  }
}

type WizardAction =
  | 'source'
  | 'catalog'
  | 'dest'
  | 'route'
  | 'mode'
  | 'compose'
  | 'daemon'
  | 'tui'
  | 'exit';

export async function runSetupWizard(parsed: ParsedArgs, ctx: CommandContext): Promise<number> {
  if (ctx.json || !ctx.io.isTty || !process.stdin.isTTY || !process.stdout.isTTY) {
    ctx.io.stderr(
      'Wizard interaktif membutuhkan terminal TTY. Gunakan subcommand non-interaktif seperti "relayhub status --json" atau "relayhub sources add --help".\n'
    );
    return 2;
  }

  const s = ansi(ctx.color);
  p.intro(formatClackIntroTitle(ctx.color, 'Setup & Quick Ops Wizard'));

  let rt: RuntimeHandle | null = null;
  let launchTuiAfter = false;

  try {
    rt = await withClackSpinner(
      true,
      'Menghubungkan ke engine RelayHub...',
      (handle) =>
        `Terhubung (${handle.mode.toUpperCase()}) · ${s.secondary(handle.url)}`,
      () => ctx.openRuntime({ startLoops: false, silentLogs: true })
    );

    await ensureClackAuth(rt);

    const ov = await rt.client.getOverview();
    const waLabel = ov.whatsapp.phone ? `${ov.whatsapp.status} (${ov.whatsapp.phone})` : ov.whatsapp.status;
    const summaryRows: Array<[string, string]> = [
      ['Workspace', `${s.bold(rt.client.getWorkspaceId())}  ${formatModeBadge(ov.relayMode, ctx.color)}`],
      ['WhatsApp', `${formatStatusBadge(ov.whatsapp.status, ctx.color)}  ${s.secondary(waLabel)}`],
      ['X Auth', ov.xAuth.configured ? s.live('● COOKIE AKTIF') : s.warn('● GUEST MODE')],
      ['Pipeline', `${ov.counts.sources} Sources -> ${ov.counts.routes} Routes -> ${ov.counts.destinations} Destinations`],
      ['Queue', `Draft ${ov.counts.drafts} · Pending ${ov.counts.pending} · 24h OK ${ov.counts.delivered24h} · Failed ${ov.counts.failed}`],
    ];
    p.note(formatKeyValue(summaryRows, { color: ctx.color }), 'Ringkasan Sistem');

    let keepGoing = true;
    while (keepGoing) {
      const action = unwrapPrompt(
        await p.select<WizardAction>({
          message: 'Apa yang ingin kamu konfigurasi atau jalankan?',
          options: [
            { value: 'source', label: 'Tambah Sumber Baru', hint: 'X, RSS, YouTube, Telegram, TikTok, GitHub, Webhook' },
            { value: 'catalog', label: 'Cari di Katalog Sumber', hint: 'Pilih akun kurasi populer siap pakai' },
            { value: 'dest', label: 'Tambah Tujuan Baru', hint: 'WA Channel/Group, Telegram, Discord, Webhook' },
            { value: 'route', label: 'Buat Route Baru', hint: 'Hubungkan Source -> Destination (+ Auto-Publish)' },
            { value: 'mode', label: 'Ubah Relay Mode', hint: 'Autopilot / Kurasi Draft / Standby' },
            { value: 'compose', label: 'Kirim Broadcast Cepat', hint: 'Kirim atau jadwalkan pesan ke multi-tujuan' },
            { value: 'daemon', label: 'Kelola Background Daemon', hint: 'Start / Restart / Stop / Cek Logs' },
            ...(ctx.launchTui
              ? [{ value: 'tui' as const, label: 'Buka Split Ops Console TUI', hint: 'Dashboard terminal real-time' }]
              : []),
            { value: 'exit', label: 'Selesai & Keluar', hint: 'Tutup wizard' },
          ],
        })
      );

      if (action === 'exit') {
        keepGoing = false;
        break;
      }
      if (action === 'tui') {
        launchTuiAfter = true;
        keepGoing = false;
        break;
      }

      try {
        if (action === 'source') await runInteractiveSourceAdd(rt, ctx.color);
        else if (action === 'catalog') await runInteractiveCatalogSearch(rt, ctx.color);
        else if (action === 'dest') await runInteractiveDestAdd(rt, ctx.color);
        else if (action === 'route') await runInteractiveRouteCreate(rt);
        else if (action === 'mode') await runInteractiveModeSwitch(rt, ctx.color);
        else if (action === 'compose') await runInteractiveCompose(rt);
        else if (action === 'daemon') await runInteractiveDaemonPanel(parsed, ctx.color);
      } catch (err) {
        if (err instanceof ClackCancelError) {
          p.log.info('Kembali ke menu utama wizard.');
        } else {
          p.log.error(err instanceof Error ? err.message : String(err));
        }
      }
    }

    if (!launchTuiAfter) {
      p.outro(
        `${s.live('Siap!')} Jalankan ${s.bold('relayhub')} untuk TUI atau ${s.bold('relayhub launch')} untuk pilih mode.`
      );
    }
  } catch (err) {
    if (err instanceof ClackCancelError) {
      return 0;
    }
    throw err;
  } finally {
    if (rt) {
      await rt.close();
    }
  }

  if (launchTuiAfter && ctx.launchTui) {
    const tuiRt = await ctx.openRuntime({ startLoops: true, silentLogs: true });
    try {
      await ctx.launchTui(tuiRt);
      return 0;
    } finally {
      await tuiRt.close();
    }
  }

  return 0;
}
