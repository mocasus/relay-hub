import fs from 'node:fs';
import QRCode from 'qrcode';
import type { DeliveryStatus, WhatsAppDriver } from '../../shared/types.js';
import { getBoolFlag, getIntFlag, getStringFlag, type ParsedArgs } from '../args.js';
import {
  ansi,
  formatBar,
  formatKeyValue,
  formatRelativeTime,
  formatStatusBadge,
  formatTable,
  truncatePlain,
} from '../format.js';
import * as p from '@clack/prompts';
import type { CommandContext } from './index.js';
import {
  canUseClackPrompts,
  ClackCancelError,
  formatClackIntroTitle,
} from '../clack-ui.js';
import { runInteractiveCompose } from '../clack-wizard.js';

function findByPrefix<T extends { id: string }>(list: T[], rawId: string): T | undefined {
  return list.find((item) => item.id === rawId || item.id.startsWith(rawId));
}

export async function runWaCommand(parsed: ParsedArgs, ctx: CommandContext): Promise<number> {
  const action = parsed.positionals[1] ?? 'status';
  const accountId = getStringFlag(parsed.flags, 'account') ?? 'primary';

  if (action === 'qr') {
    const rt = await ctx.openRuntime({ startLoops: true, silentLogs: true });
    try {
      await rt.client.connectWaAccount(accountId);
      const s = ansi(ctx.color);
      let lastQr: string | null = null;
      const deadline = Date.now() + 90_000;

      while (Date.now() < deadline) {
        const st = await rt.client.getWhatsAppStatus(accountId);
        if (st.status === 'CONNECTED') {
          if (ctx.json) ctx.printJson({ connected: true, status: st });
          else ctx.io.stdout(`\n${s.live('● TERHUBUNG')} WhatsApp (${accountId}) ${st.phone ?? ''}\n`);
          return 0;
        }
        const qr = await rt.client.getWaAccountQr(accountId);
        if (qr.qrText && qr.qrText !== lastQr) {
          lastQr = qr.qrText;
          if (ctx.json) {
            ctx.printJson({ status: st.status, qrText: qr.qrText });
            return 0;
          }
          const rendered = await QRCode.toString(qr.qrText, { type: 'terminal', small: true });
          ctx.io.stdout(
            `\n${s.bold(`SCAN QR WHATSAPP (${accountId})`)}  ${s.muted('Perangkat Tertaut -> Tautkan Perangkat')}\n` +
              `${rendered}\n` +
              `${s.secondary('Menunggu scan dari HP... (Ctrl+C untuk batal)')}\n`
          );
        }
        await new Promise((r) => setTimeout(r, 1500));
      }
      ctx.io.stderr('Timeout menunggu scan QR WhatsApp.\n');
      return 1;
    } finally {
      await rt.close();
    }
  }

  const rt = await ctx.openRuntime({ startLoops: false });
  try {
    if (action === 'status') {
      const st = await rt.client.getWhatsAppStatus(accountId);
      if (ctx.json) ctx.printJson(st);
      else {
        ctx.io.stdout(
          `${formatKeyValue(
            [
              ['Account', accountId],
              ['Driver', st.driver],
              ['Status', formatStatusBadge(st.status, ctx.color)],
              ['Phone', st.phone ?? '-'],
              ['Detail', st.detail ?? '-'],
            ],
            { color: ctx.color }
          )}\n`
        );
      }
      return 0;
    }

    if (action === 'accounts') {
      const { accounts } = await rt.client.listWaAccounts();
      if (ctx.json) ctx.printJson({ accounts });
      else {
        const rows = accounts.map((a) => [
          a.id,
          a.label,
          a.driver,
          formatStatusBadge(a.status ?? 'DISCONNECTED', ctx.color),
          a.phone ?? '-',
        ]);
        ctx.io.stdout(`${formatTable(['ID', 'LABEL', 'DRIVER', 'STATUS', 'PHONE'], rows, { color: ctx.color })}\n`);
      }
      return 0;
    }

    if (action === 'add-account') {
      const label = parsed.positionals.slice(2).join(' ').trim() || getStringFlag(parsed.flags, 'label');
      if (!label) {
        ctx.io.stderr('Gunakan: relayhub wa add-account <label> [--driver baileys|waha]\n');
        return 2;
      }
      const res = await rt.client.createWaAccount({
        label,
        driver: getStringFlag(parsed.flags, 'driver') as WhatsAppDriver | undefined,
        wahaSession: getStringFlag(parsed.flags, 'session'),
      });
      if (ctx.json) ctx.printJson(res);
      else ctx.io.stdout(`Akun WA dibuat: ${res.account.id} (${res.account.label})\n`);
      return 0;
    }

    if (action === 'rm-account') {
      const id = parsed.positionals[2];
      if (!id) {
        ctx.io.stderr('Gunakan: relayhub wa rm-account <accountId>\n');
        return 2;
      }
      const res = await rt.client.deleteWaAccount(id);
      if (ctx.json) ctx.printJson(res);
      else ctx.io.stdout(`Akun WA "${id}" dihapus.\n`);
      return 0;
    }

    if (action === 'connect') {
      if (rt.mode === 'embedded') {
        ctx.io.stderr(
          'Tidak ada server persisten yang berjalan. Jalankan "relayhub wa qr" untuk pairing atau mulai "relayhub" / "relayhub server".\n'
        );
        return 1;
      }
      const st = await rt.client.connectWaAccount(accountId);
      if (ctx.json) ctx.printJson(st);
      else ctx.io.stdout(`WA (${accountId}): ${formatStatusBadge(st.status, ctx.color)} — ${st.detail}\n`);
      return 0;
    }

    if (action === 'disconnect') {
      const wipe = getBoolFlag(parsed.flags, 'wipe');
      const st = await rt.client.disconnectWaAccount(accountId, wipe);
      if (ctx.json) ctx.printJson(st);
      else ctx.io.stdout(`WA (${accountId}) diputus${wipe ? ' (sesi dihapus)' : ''}.\n`);
      return 0;
    }

    if (action === 'channels') {
      if (rt.mode === 'embedded') {
        await rt.waitForWhatsAppConnected(accountId);
      }
      const { channels } = await rt.client.listWaAccountChannels(accountId);
      if (ctx.json) ctx.printJson({ channels });
      else if (channels.length === 0) {
        ctx.io.stdout('Tidak ada WhatsApp Channel (OWNER/ADMIN) ditemukan.\n');
      } else {
        const rows = channels.map((c) => [
          c.id,
          c.name,
          c.role ?? '-',
          c.subscribersCount !== undefined ? String(c.subscribersCount) : '-',
        ]);
        ctx.io.stdout(`${formatTable(['JID', 'NAME', 'ROLE', 'SUBS'], rows, { color: ctx.color })}\n`);
      }
      return 0;
    }

    if (action === 'groups') {
      if (rt.mode === 'embedded') {
        await rt.waitForWhatsAppConnected(accountId);
      }
      const { groups } = await rt.client.listWaAccountGroups(accountId);
      if (ctx.json) ctx.printJson({ groups });
      else if (groups.length === 0) {
        ctx.io.stdout('Tidak ada WhatsApp Group ditemukan.\n');
      } else {
        const rows = groups.map((g) => [
          g.id,
          g.name,
          g.participantsCount !== undefined ? String(g.participantsCount) : '-',
        ]);
        ctx.io.stdout(`${formatTable(['JID', 'NAME', 'MEMBERS'], rows, { color: ctx.color })}\n`);
      }
      return 0;
    }

    if (action === 'resolve') {
      const ref = parsed.positionals[2];
      if (!ref) {
        ctx.io.stderr('Gunakan: relayhub wa resolve <inviteLink|jid> [--account primary]\n');
        return 2;
      }
      if (rt.mode === 'embedded') {
        await rt.waitForWhatsAppConnected(accountId);
      }
      const res = await rt.client.resolveWhatsAppChannel(ref, accountId);
      if (ctx.json) ctx.printJson(res);
      else ctx.io.stdout(`${res.channel.name}  ->  ${res.channel.id}\n`);
      return 0;
    }

    ctx.io.stderr(`Subcommand wa tidak dikenal: ${action}\n`);
    return 2;
  } finally {
    await rt.close();
  }
}

export async function runQueueCommand(parsed: ParsedArgs, ctx: CommandContext): Promise<number> {
  const action = parsed.positionals[1] ?? 'list';
  const rt = await ctx.openRuntime({ startLoops: false });
  try {
    if (action === 'list') {
      const status = getStringFlag(parsed.flags, 'status')?.toUpperCase() as DeliveryStatus | undefined;
      const limit = getIntFlag(parsed.flags, 'limit') ?? 50;
      const { deliveries } = await rt.client.listDeliveries(status, limit);
      if (ctx.json) {
        ctx.printJson({ deliveries });
      } else if (deliveries.length === 0) {
        ctx.io.stdout('Antrean kosong.\n');
      } else {
        const rows = deliveries.map((d) => [
          d.id.slice(0, 10),
          formatStatusBadge(d.status, ctx.color),
          d.sourceName ?? '-',
          d.destinationName ?? '-',
          truncatePlain(d.renderedText ?? d.item?.text ?? '', 38),
          formatRelativeTime(d.createdAt),
        ]);
        ctx.io.stdout(
          `${formatTable(['ID', 'STATUS', 'SOURCE', 'DEST', 'CAPTION', 'TIME'], rows, { color: ctx.color })}\n`
        );
      }
      return 0;
    }

    if (action === 'approve') {
      const id = parsed.positionals[2];
      if (!id) {
        ctx.io.stderr('Gunakan: relayhub queue approve <deliveryId> [--text "caption baru"]\n');
        return 2;
      }
      const { deliveries } = await rt.client.listDeliveries(undefined, 200);
      const target = findByPrefix(deliveries, id);
      if (!target) {
        ctx.io.stderr(`Delivery tidak ditemukan: ${id}\n`);
        return 1;
      }
      const res = await rt.client.approveDelivery(target.id, getStringFlag(parsed.flags, 'text'));
      if (ctx.json) ctx.printJson(res);
      else ctx.io.stdout(`Draft ${res.delivery.id} disetujui -> ${res.delivery.status}\n`);
      return 0;
    }

    if (action === 'approve-all') {
      const res = await rt.client.approveAllDrafts();
      if (ctx.json) ctx.printJson(res);
      else ctx.io.stdout(`${res.count} draft disetujui ke antrean kirim.\n`);
      return 0;
    }

    if (action === 'retry') {
      const id = parsed.positionals[2];
      if (!id) {
        ctx.io.stderr('Gunakan: relayhub queue retry <deliveryId>\n');
        return 2;
      }
      const { deliveries } = await rt.client.listDeliveries(undefined, 200);
      const target = findByPrefix(deliveries, id);
      if (!target) {
        ctx.io.stderr(`Delivery tidak ditemukan: ${id}\n`);
        return 1;
      }
      const res = await rt.client.retryDelivery(target.id);
      if (ctx.json) ctx.printJson(res);
      else ctx.io.stdout(`Delivery ${res.delivery.id} dijadwalkan ulang -> ${res.delivery.status}\n`);
      return 0;
    }

    if (action === 'retry-all') {
      const res = await rt.client.retryAllFailed();
      if (ctx.json) ctx.printJson(res);
      else ctx.io.stdout(`${res.count} pengiriman gagal dijadwalkan ulang.\n`);
      return 0;
    }

    if (action === 'send-now') {
      const id = parsed.positionals[2];
      if (!id) {
        ctx.io.stderr('Gunakan: relayhub queue send-now <deliveryId>\n');
        return 2;
      }
      const { deliveries } = await rt.client.listDeliveries(undefined, 200);
      const target = findByPrefix(deliveries, id);
      if (!target) {
        ctx.io.stderr(`Delivery tidak ditemukan: ${id}\n`);
        return 1;
      }
      const res = await rt.client.sendDeliveryNow(target.id);
      if (ctx.json) ctx.printJson(res);
      else ctx.io.stdout(`Delivery ${res.delivery.id} dipercepat kirim sekarang.\n`);
      return 0;
    }

    ctx.io.stderr(`Subcommand queue tidak dikenal: ${action}\n`);
    return 2;
  } finally {
    await rt.close();
  }
}

export async function runComposeCommand(parsed: ParsedArgs, ctx: CommandContext): Promise<number> {
  const text = getStringFlag(parsed.flags, 'text') ?? parsed.positionals.slice(1).join(' ').trim();
  const destRaw = getStringFlag(parsed.flags, 'dest', 'dests') ?? '';
  const destinationIds = destRaw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (!text && destinationIds.length === 0 && canUseClackPrompts(ctx)) {
    const rt = await ctx.openRuntime({ startLoops: false, silentLogs: true });
    try {
      p.intro(formatClackIntroTitle(ctx.color, 'Compose Broadcast'));
      await runInteractiveCompose(rt);
      p.outro('Selesai.');
      return 0;
    } catch (err) {
      if (err instanceof ClackCancelError) return 0;
      throw err;
    } finally {
      await rt.close();
    }
  }

  if (!text || destinationIds.length === 0) {
    ctx.io.stderr(
      'Gunakan: relayhub compose --text "pesan" --dest id1,id2 [--title "..."] [--file path] [--media-url url] [--repeat 6] [--schedule ISO] [--now]\n'
    );
    return 2;
  }

  const sendNow = getBoolFlag(parsed.flags, 'now') || (!getStringFlag(parsed.flags, 'schedule') && !getIntFlag(parsed.flags, 'repeat'));
  const rt = await ctx.openRuntime({ startLoops: false });
  try {
    let mediaUrl = getStringFlag(parsed.flags, 'media-url');
    let mediaType = getStringFlag(parsed.flags, 'media-type') as 'image' | 'video' | undefined;
    const localFile = getStringFlag(parsed.flags, 'file');
    if (localFile) {
      const { upload } = await rt.client.uploadLocalFile(localFile, 'media');
      mediaUrl = upload.url;
      mediaType = upload.mimeType.startsWith('video/') ? 'video' : 'image';
    }

    if (sendNow && rt.mode === 'embedded') {
      const { destinations } = await rt.client.listDestinations();
      const targets = destinations.filter((d) => destinationIds.includes(d.id));
      for (const t of targets) {
        if (t.type === 'whatsapp-channel' || t.type === 'whatsapp-group') {
          await rt.waitForWhatsAppConnected(t.waAccountId || 'primary');
        }
      }
    }

    const res = await rt.client.createBroadcast({
      title: getStringFlag(parsed.flags, 'title'),
      text,
      mediaUrl,
      mediaType,
      destinationIds,
      repeatEveryHours: getIntFlag(parsed.flags, 'repeat'),
      nextRunAt: getStringFlag(parsed.flags, 'schedule'),
      sendNow,
    });

    if (ctx.json) ctx.printJson(res);
    else if (res.runResult) {
      ctx.io.stdout(
        `Broadcast dikirim ke ${res.runResult.sentCount} tujuan` +
          (res.runResult.errors.length > 0 ? ` (${res.runResult.errors.length} error: ${res.runResult.errors.join('; ')})` : '') +
          '.\n'
      );
    } else {
      ctx.io.stdout(`Broadcast dijadwalkan: ${res.broadcast.id} (next: ${res.broadcast.nextRunAt})\n`);
    }
    return 0;
  } finally {
    await rt.close();
  }
}

export async function runBroadcastsCommand(parsed: ParsedArgs, ctx: CommandContext): Promise<number> {
  const action = parsed.positionals[1] ?? 'list';
  const rt = await ctx.openRuntime({ startLoops: false });
  try {
    if (action === 'list') {
      const { broadcasts } = await rt.client.listBroadcasts();
      if (ctx.json) ctx.printJson({ broadcasts });
      else if (broadcasts.length === 0) ctx.io.stdout('Belum ada broadcast terjadwal.\n');
      else {
        const rows = broadcasts.map((b) => [
          b.id.slice(0, 10),
          b.title || truncatePlain(b.text, 28),
          b.repeatEveryHours > 0 ? `tiap ${b.repeatEveryHours}j` : '1x',
          b.enabled ? formatStatusBadge('AKTIF', ctx.color) : formatStatusBadge('JEDA', ctx.color),
          b.nextRunAt.slice(0, 16),
        ]);
        ctx.io.stdout(`${formatTable(['ID', 'TITLE', 'REPEAT', 'STATUS', 'NEXT RUN'], rows, { color: ctx.color })}\n`);
      }
      return 0;
    }

    if (action === 'run') {
      const id = parsed.positionals[2];
      if (!id) {
        ctx.io.stderr('Gunakan: relayhub broadcasts run <id>\n');
        return 2;
      }
      const { broadcasts } = await rt.client.listBroadcasts();
      const target = findByPrefix(broadcasts, id);
      if (!target) {
        ctx.io.stderr(`Broadcast tidak ditemukan: ${id}\n`);
        return 1;
      }
      if (rt.mode === 'embedded') {
        const { destinations } = await rt.client.listDestinations();
        const destTargets = destinations.filter((d) => target.destinationIds.includes(d.id));
        for (const d of destTargets) {
          if (d.type === 'whatsapp-channel' || d.type === 'whatsapp-group') {
            await rt.waitForWhatsAppConnected(d.waAccountId || 'primary');
          }
        }
      }
      const res = await rt.client.runBroadcastNow(target.id);
      if (ctx.json) ctx.printJson(res);
      else ctx.io.stdout(`Broadcast dijalankan: ${res.sentCount} terkirim, ${res.errors.length} error.\n`);
      return 0;
    }

    if (action === 'toggle') {
      const id = parsed.positionals[2];
      if (!id) {
        ctx.io.stderr('Gunakan: relayhub broadcasts toggle <id>\n');
        return 2;
      }
      const { broadcasts } = await rt.client.listBroadcasts();
      const target = broadcasts.find((b) => b.id === id || b.id.startsWith(id));
      if (!target) {
        ctx.io.stderr(`Broadcast tidak ditemukan: ${id}\n`);
        return 1;
      }
      const res = await rt.client.updateBroadcast(target.id, { enabled: !target.enabled });
      if (ctx.json) ctx.printJson(res);
      else ctx.io.stdout(`Broadcast ${res.broadcast.id}: ${res.broadcast.enabled ? 'AKTIF' : 'JEDA'}\n`);
      return 0;
    }

    if (action === 'rm' || action === 'delete') {
      const id = parsed.positionals[2];
      if (!id) {
        ctx.io.stderr('Gunakan: relayhub broadcasts rm <id>\n');
        return 2;
      }
      const { broadcasts } = await rt.client.listBroadcasts();
      const target = findByPrefix(broadcasts, id);
      if (!target) {
        ctx.io.stderr(`Broadcast tidak ditemukan: ${id}\n`);
        return 1;
      }
      const res = await rt.client.deleteBroadcast(target.id);
      if (ctx.json) ctx.printJson(res);
      else ctx.io.stdout(`Broadcast ${target.id} dihapus.\n`);
      return 0;
    }

    ctx.io.stderr(`Subcommand broadcasts tidak dikenal: ${action}\n`);
    return 2;
  } finally {
    await rt.close();
  }
}

export async function runAnalyticsCommand(_parsed: ParsedArgs, ctx: CommandContext): Promise<number> {
  const rt = await ctx.openRuntime({ startLoops: false });
  try {
    const data = await rt.client.getAnalytics();
    if (ctx.json) {
      ctx.printJson(data);
      return 0;
    }

    const s = ansi(ctx.color);
    const maxDay = Math.max(1, ...data.daily.map((d) => d.delivered + d.failed));
    ctx.io.stdout(
      `${s.bold('ANALYTICS 7 HARI')}  ${s.live(`Success ${data.summary.successRate}%`)}  (${data.summary.totalDelivered} delivered / ${data.summary.totalFailed} failed)\n`
    );
    ctx.io.stdout(`${s.muted('─'.repeat(58))}\n`);

    const dayRows = data.daily.map((d) => [
      d.date,
      s.live(formatBar(d.delivered, maxDay, 16)),
      String(d.delivered),
      String(d.failed),
    ]);
    ctx.io.stdout(`${formatTable(['DATE', 'DELIVERED', 'OK', 'FAIL'], dayRows, { color: ctx.color })}\n`);

    if (data.topSources.length > 0) {
      ctx.io.stdout(`\n${s.bold('TOP SOURCES')}\n`);
      const sRows = data.topSources.slice(0, 5).map((x) => [x.name, x.type, String(x.count)]);
      ctx.io.stdout(`${formatTable(['SOURCE', 'TYPE', 'POSTS'], sRows, { color: ctx.color })}\n`);
    }
    return 0;
  } finally {
    await rt.close();
  }
}

export async function runSettingsCommand(parsed: ParsedArgs, ctx: CommandContext): Promise<number> {
  const action = parsed.positionals[1] ?? 'get';
  const rt = await ctx.openRuntime({ startLoops: false });
  try {
    if (action === 'get') {
      const { settings } = await rt.client.getSettings();
      if (ctx.json) ctx.printJson({ settings });
      else {
        ctx.io.stdout(
          `${formatKeyValue(
            [
              ['Relay Mode', settings.relayMode],
              ['WA Driver', settings.waDriver],
              ['X Cookie', settings.xAuthToken ? 'terpasang' : 'kosong (Guest)'],
              ['X Proxy', settings.xProxyUrl || '-'],
              ['Send Delay', `${settings.minSendDelayMs}ms (+${settings.maxSendJitterMs}ms jitter)`],
              ['Dedup', settings.dedupEnabled ? `aktif (${settings.dedupWindowHours}j)` : 'nonaktif'],
              ['Watermark', settings.watermark.enabled ? `${settings.watermark.mode} (${settings.watermark.position})` : 'nonaktif'],
              ['Alert Webhook', settings.alertWebhookUrl || '-'],
            ],
            { color: ctx.color }
          )}\n`
        );
      }
      return 0;
    }

    if (action === 'set') {
      const rawJson = getStringFlag(parsed.flags, 'json-patch', 'config') ?? parsed.positionals[2];
      if (!rawJson) {
        ctx.io.stderr('Gunakan: relayhub settings set \'{"minSendDelayMs":15000}\'\n');
        return 2;
      }
      const patch = JSON.parse(rawJson) as Record<string, unknown>;
      const res = await rt.client.updateSettings(patch);
      if (ctx.json) ctx.printJson(res);
      else ctx.io.stdout('Pengaturan diperbarui.\n');
      return 0;
    }

    if (action === 'set-x-cookie') {
      const rawCookie = parsed.positionals.slice(2).join(' ').trim() || getStringFlag(parsed.flags, 'cookie');
      if (!rawCookie) {
        ctx.io.stderr('Gunakan: relayhub settings set-x-cookie "<json|curl|raw header>"\n');
        return 2;
      }
      const res = await rt.client.updateSettings({ xRawCookie: rawCookie });
      if (ctx.json) ctx.printJson(res);
      else ctx.io.stdout('Cookie X disimpan.\n');
      return 0;
    }

    if (action === 'set-proxy') {
      const url = parsed.positionals[2] ?? '';
      const res = await rt.client.updateSettings({ xProxyUrl: url });
      if (ctx.json) ctx.printJson(res);
      else ctx.io.stdout(url ? `Proxy X diset ke ${url}.\n` : 'Proxy X dinonaktifkan.\n');
      return 0;
    }

    if (action === 'set-password') {
      const password = getStringFlag(parsed.flags, 'password') ?? parsed.positionals[2] ?? '';
      const currentPassword = getStringFlag(parsed.flags, 'current');
      const res = await rt.client.updateDashboardPassword({ password, currentPassword });
      if (ctx.json) ctx.printJson(res);
      else ctx.io.stdout(res.enabled ? 'Dashboard Password aktif.\n' : 'Dashboard Password dinonaktifkan.\n');
      return 0;
    }

    if (action === 'test-x') {
      const res = await rt.client.testXConnection();
      if (ctx.json) ctx.printJson(res);
      else ctx.io.stdout(`${formatStatusBadge(res.ok ? 'OK' : 'ERROR', ctx.color)} [${res.mode}] ${res.detail}\n`);
      return res.ok ? 0 : 1;
    }

    if (action === 'test-waha') {
      const res = await rt.client.testWahaConnection();
      if (ctx.json) ctx.printJson(res);
      else ctx.io.stdout(`${formatStatusBadge(res.status.status, ctx.color)} ${res.status.detail}\n`);
      return res.ok ? 0 : 1;
    }

    if (action === 'test-alert') {
      const res = await rt.client.testAlertWebhook(getStringFlag(parsed.flags, 'webhook'));
      if (ctx.json) ctx.printJson(res);
      else ctx.io.stdout(`${formatStatusBadge(res.ok ? 'OK' : 'ERROR', ctx.color)} ${res.detail}\n`);
      return res.ok ? 0 : 1;
    }

    if (action === 'cleanup') {
      const res = await rt.client.cleanupMaintenance({
        olderThanDays: getIntFlag(parsed.flags, 'days') ?? 30,
        includeFailed: getBoolFlag(parsed.flags, 'include-failed'),
      });
      if (ctx.json) ctx.printJson(res);
      else ctx.io.stdout(`Cleanup selesai: ${res.deletedDeliveries} deliveries, ${res.deletedItems} items dihapus.\n`);
      return 0;
    }

    if (action === 'export') {
      const payload = await rt.client.exportConfig();
      const outPath = getStringFlag(parsed.flags, 'out') ?? parsed.positionals[2];
      if (outPath) {
        fs.writeFileSync(outPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
        if (ctx.json) ctx.printJson({ ok: true, file: outPath });
        else ctx.io.stdout(`Config diekspor ke ${outPath}\n`);
      } else {
        ctx.printJson(payload);
      }
      return 0;
    }

    if (action === 'import') {
      const file = parsed.positionals[2] ?? getStringFlag(parsed.flags, 'file');
      if (!file || !fs.existsSync(file)) {
        ctx.io.stderr('Gunakan: relayhub settings import <config.json>\n');
        return 2;
      }
      const payload = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
      const res = await rt.client.importConfig(payload);
      if (ctx.json) ctx.printJson(res);
      else {
        ctx.io.stdout(
          `Import selesai: ${res.importedSources} sources, ${res.importedDestinations} destinations, ${res.importedRoutes} routes.\n`
        );
      }
      return 0;
    }

    if (action === 'diagnostics') {
      const diag = await rt.client.getDiagnostics();
      if (ctx.json) ctx.printJson(diag);
      else {
        ctx.io.stdout(
          `${formatKeyValue(
            [
              ['Node', diag.nodeVersion],
              ['Uptime', `${diag.uptimeSec}d`],
              ['Relay Mode', diag.relayMode],
              ['DB Size', `${diag.storage.dbSizeKb} KB (${diag.storage.totalItems} items / ${diag.storage.totalDeliveries} deliveries)`],
              ['WA Status', formatStatusBadge(diag.whatsapp.status, ctx.color)],
              ['X Cookie', diag.xCookie.looksValid ? 'valid' : diag.xCookie.hint],
              ['Source Errors', String(diag.sourceErrors.length)],
            ],
            { color: ctx.color }
          )}\n`
        );
      }
      return 0;
    }

    ctx.io.stderr(`Subcommand settings tidak dikenal: ${action}\n`);
    return 2;
  } finally {
    await rt.close();
  }
}

export async function runBackupCommand(parsed: ParsedArgs, ctx: CommandContext): Promise<number> {
  const action = parsed.positionals[1] ?? 'list';
  const rt = await ctx.openRuntime({ startLoops: false });
  try {
    if (action === 'list' || action === 'ls') {
      const { backups } = await rt.client.listBackups();
      if (ctx.json) ctx.printJson({ backups });
      else if (backups.length === 0) ctx.io.stdout('Belum ada backup database.\n');
      else {
        const rows = backups.map((b) => [
          b.filename,
          `${(b.sizeBytes / 1024).toFixed(0)} KB`,
          b.createdAt.slice(0, 19).replace('T', ' '),
        ]);
        ctx.io.stdout(`${formatTable(['FILE', 'SIZE', 'CREATED'], rows, { color: ctx.color })}\n`);
      }
      return 0;
    }

    if (action === 'create' || action === 'now') {
      const keep = getIntFlag(parsed.flags, 'keep');
      const res = await rt.client.createBackup(keep);
      if (ctx.json) ctx.printJson(res);
      else {
        ctx.io.stdout(`Backup dibuat: ${res.backup.filename} (${(res.backup.sizeBytes / 1024).toFixed(0)} KB)\n`);
        if (res.removed.length > 0) {
          ctx.io.stdout(`Dihapus (retensi): ${res.removed.join(', ')}\n`);
        }
      }
      return 0;
    }

    if (action === 'rm' || action === 'delete') {
      const filename = parsed.positionals[2];
      if (!filename) {
        ctx.io.stderr('Gunakan: relayhub backup rm <filename>\n');
        return 2;
      }
      const res = await rt.client.deleteBackup(filename);
      if (ctx.json) ctx.printJson(res);
      else ctx.io.stdout(`Backup dihapus: ${res.deleted}\n`);
      return 0;
    }

    ctx.io.stderr(`Subcommand backup tidak dikenal: ${action}\n`);
    return 2;
  } finally {
    await rt.close();
  }
}
