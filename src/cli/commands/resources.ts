import fs from 'node:fs';
import type {
  DestinationConfig,
  DestinationType,
  DestinationWatermarkMode,
  RouteFilters,
  SourceConfig,
  SourceType,
} from '../../shared/types.js';
import { getBoolFlag, getIntFlag, getStringFlag, type ParsedArgs } from '../args.js';
import {
  ansi,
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
import { runInteractiveDestAdd, runInteractiveSourceAdd } from '../clack-wizard.js';

function buildSourceConfig(type: SourceType, target: string, parsed: ParsedArgs): SourceConfig {
  const rawJson = getStringFlag(parsed.flags, 'config');
  if (rawJson) {
    return JSON.parse(rawJson) as SourceConfig;
  }
  switch (type) {
    case 'x':
      return { username: target };
    case 'rss':
      return { feedUrl: target };
    case 'youtube':
      return { channelInput: target };
    case 'telegram-public':
      return { channelUsername: target };
    case 'bluesky':
      return { handle: target };
    case 'instagram':
      return {
        username: target,
        bridgeUrl: getStringFlag(parsed.flags, 'bridge'),
        sessionId: getStringFlag(parsed.flags, 'session-id'),
      };
    case 'tiktok':
    case 'threads':
      return {
        username: target,
        bridgeUrl: getStringFlag(parsed.flags, 'bridge'),
      };
    case 'github-releases':
      return {
        repo: target,
        includePrereleases: getBoolFlag(parsed.flags, 'prereleases'),
      };
    case 'webhook':
      return {
        defaultAuthor: target || getStringFlag(parsed.flags, 'author'),
      };
  }
}

function buildDestinationConfig(
  type: DestinationType,
  target: string,
  parsed: ParsedArgs
): DestinationConfig {
  const rawJson = getStringFlag(parsed.flags, 'config');
  if (rawJson) {
    return JSON.parse(rawJson) as DestinationConfig;
  }
  switch (type) {
    case 'whatsapp-channel':
      return { channelJid: target, channelName: getStringFlag(parsed.flags, 'name') };
    case 'whatsapp-group':
      return { groupJid: target, groupName: getStringFlag(parsed.flags, 'name') };
    case 'telegram':
      return {
        botToken: getStringFlag(parsed.flags, 'bot-token') ?? '',
        chatId: target || getStringFlag(parsed.flags, 'chat-id') || '',
      };
    case 'discord':
      return { webhookUrl: target };
    case 'webhook-out':
      return {
        url: target,
        secretHeader: getStringFlag(parsed.flags, 'secret-header'),
        secretValue: getStringFlag(parsed.flags, 'secret-value'),
      };
  }
}

function findByPrefix<T extends { id: string }>(list: T[], rawId: string): T | undefined {
  return list.find((item) => item.id === rawId || item.id.startsWith(rawId));
}

export async function runSourcesCommand(parsed: ParsedArgs, ctx: CommandContext): Promise<number> {
  const action = parsed.positionals[1] ?? 'list';
  const rt = await ctx.openRuntime({ startLoops: false });
  try {
    if (action === 'list') {
      const { sources } = await rt.client.listSources();
      if (ctx.json) {
        ctx.printJson({ sources });
      } else if (sources.length === 0) {
        ctx.io.stdout('Belum ada source pada workspace ini.\n');
      } else {
        const rows = sources.map((src) => [
          src.id.slice(0, 10),
          src.type,
          src.name,
          src.enabled ? formatStatusBadge('AKTIF', ctx.color) : formatStatusBadge('JEDA', ctx.color),
          `${src.pollIntervalSec}d`,
          formatRelativeTime(src.lastPolledAt),
        ]);
        ctx.io.stdout(
          `${formatTable(['ID', 'TYPE', 'NAME', 'STATUS', 'INT', 'LAST SYNC'], rows, { color: ctx.color })}\n`
        );
      }
      return 0;
    }

    if (action === 'add') {
      const type = getStringFlag(parsed.flags, 'type') as SourceType | undefined;
      const target = getStringFlag(parsed.flags, 'target') ?? parsed.positionals[2] ?? '';
      if (!type && !target && !getStringFlag(parsed.flags, 'config') && canUseClackPrompts(ctx)) {
        p.intro(formatClackIntroTitle(ctx.color, 'Tambah Sumber Baru'));
        try {
          await runInteractiveSourceAdd(rt, ctx.color);
          p.outro('Sumber selesai dikonfigurasi.');
          return 0;
        } catch (err) {
          if (err instanceof ClackCancelError) return 0;
          throw err;
        }
      }
      if (!type || (!target && type !== 'webhook' && !getStringFlag(parsed.flags, 'config'))) {
        ctx.io.stderr(
          'Gunakan: relayhub sources add --type <x|rss|youtube|telegram-public|bluesky|instagram|tiktok|threads|github-releases|webhook> --target <handle/url> [--name <label>] [--interval <sec>]\n'
        );
        return 2;
      }
      const config = buildSourceConfig(type, target, parsed);
      const res = await rt.client.createSource({
        type,
        name: getStringFlag(parsed.flags, 'name'),
        config,
        pollIntervalSec: getIntFlag(parsed.flags, 'interval'),
      });
      if (ctx.json) ctx.printJson(res);
      else ctx.io.stdout(`Source dibuat: ${res.source.id} (${res.source.type} · ${res.source.name})\n`);
      return 0;
    }

    if (action === 'search') {
      const query = parsed.positionals.slice(2).join(' ').trim();
      if (!query) {
        ctx.io.stderr('Gunakan: relayhub sources search <query> [--platform x]\n');
        return 2;
      }
      const platformRaw = getStringFlag(parsed.flags, 'platform');
      const platforms = platformRaw
        ? platformRaw.split(',').map((item) => item.trim()).filter(Boolean)
        : undefined;
      const res = await rt.client.searchCatalog(query, platforms);
      if (ctx.json) {
        ctx.printJson(res);
      } else if (res.recommendations.length === 0) {
        ctx.io.stdout(`Tidak ada rekomendasi untuk "${query}".\n`);
      } else {
        if (res.topic) ctx.io.stdout(`Topik: ${res.topic.label}\n`);
        const rows = res.recommendations.map((rec) => [
          rec.platform,
          rec.handle,
          truncatePlain(rec.displayName, 40),
          rec.verified ? '✓' : '-',
        ]);
        ctx.io.stdout(
          `${formatTable(['PLATFORM', 'HANDLE', 'DISPLAY NAME', 'VERIFIED'], rows, { color: ctx.color })}\n`
        );
      }
      return 0;
    }

    if (action === 'add-from-catalog') {
      const catalogId = parsed.positionals[2] ?? '';
      if (!catalogId) {
        ctx.io.stderr(
          'Gunakan: relayhub sources add-from-catalog <catalogId> [--name <label>] [--interval <sec>] [--dest <id[,id...]>] [--no-route]\n'
        );
        return 2;
      }
      const destIds = (getStringFlag(parsed.flags, 'dest', 'destination', 'dests') ?? '')
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);
      const willCreateRoutes = !getBoolFlag(parsed.flags, 'no-route') && destIds.length > 0;
      const res = await rt.client.createSourceFromCatalog({
        catalogId,
        name: getStringFlag(parsed.flags, 'name'),
        pollIntervalSec: getIntFlag(parsed.flags, 'interval'),
      });
      let routesResult: Awaited<ReturnType<typeof rt.client.batchCreateRoutes>> | null = null;
      let routeError: string | null = null;
      if (willCreateRoutes) {
        try {
          routesResult = await rt.client.batchCreateRoutes({
            sourceIds: [res.source.id],
            destinationIds: destIds,
          });
        } catch (err) {
          routeError = err instanceof Error ? err.message : String(err);
        }
      }
      if (routeError) {
        if (ctx.json) {
          ctx.printJson({ source: res.source, routesError: routeError });
        } else {
          ctx.io.stdout(`Source dibuat: ${res.source.id} (${res.source.type} · ${res.source.name})\n`);
          ctx.io.stderr(`Gagal membuat route: ${routeError}\n`);
        }
        return 1;
      }
      if (ctx.json) {
        ctx.printJson(routesResult ? { source: res.source, routes: routesResult } : res);
      } else {
        ctx.io.stdout(`Source dibuat: ${res.source.id} (${res.source.type} · ${res.source.name})\n`);
        if (routesResult) {
          ctx.io.stdout(
            `Route dibuat: ${routesResult.created.length} dibuat, ${routesResult.skippedExisting} sudah ada.\n`
          );
        }
      }
      return 0;
    }

    if (action === 'bulk') {
      const file = getStringFlag(parsed.flags, 'file');
      const raw = file
        ? fs.readFileSync(file, 'utf8')
        : getStringFlag(parsed.flags, 'handles') ?? parsed.positionals.slice(2).join(',');
      const usernames = raw
        .split(/[\n,;]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (usernames.length === 0) {
        ctx.io.stderr('Gunakan: relayhub sources bulk @user1,@user2 [--file handles.txt] [--dest <id>]\n');
        return 2;
      }
      const res = await rt.client.bulkCreateSources({
        usernames,
        pollIntervalSec: getIntFlag(parsed.flags, 'interval'),
        destinationId: getStringFlag(parsed.flags, 'dest'),
        autoPublish: !getBoolFlag(parsed.flags, 'draft'),
      });
      if (ctx.json) ctx.printJson(res);
      else {
        ctx.io.stdout(
          `Bulk import selesai: ${res.created.length} dibuat, ${res.skipped.length} dilewati, ${res.routesCreated} route dibuat.\n`
        );
      }
      return 0;
    }

    if (action === 'sync') {
      const id = parsed.positionals[2];
      if (!id) {
        ctx.io.stderr('Gunakan: relayhub sources sync <sourceId> [--force]\n');
        return 2;
      }
      const { sources } = await rt.client.listSources();
      const target = findByPrefix(sources, id);
      if (!target) {
        ctx.io.stderr(`Source tidak ditemukan: ${id}\n`);
        return 1;
      }
      const res = await rt.client.syncSource(target.id, getBoolFlag(parsed.flags, 'force'));
      if (ctx.json) ctx.printJson(res);
      else {
        const r = res.result;
        ctx.io.stdout(
          `Sync selesai: fetched=${r.fetchedCount} new=${r.newItemsCount} enqueued=${r.enqueuedCount} seeded=${r.seededNow}\n`
        );
      }
      return 0;
    }

    if (action === 'preview') {
      const id = parsed.positionals[2];
      if (!id) {
        ctx.io.stderr('Gunakan: relayhub sources preview <sourceId>\n');
        return 2;
      }
      const { sources } = await rt.client.listSources();
      const target = findByPrefix(sources, id);
      if (!target) {
        ctx.io.stderr(`Source tidak ditemukan: ${id}\n`);
        return 1;
      }
      const res = await rt.client.testSource(target.id);
      if (ctx.json) ctx.printJson(res);
      else {
        const rows = res.posts.map((p, idx) => [
          String(idx + 1),
          p.alreadyPosted ? 'POSTED' : 'BARU',
          p.authorHandle,
          truncatePlain(p.text || '(media only)', 44),
        ]);
        ctx.io.stdout(`${formatTable(['#', 'STATE', 'AUTHOR', 'TEXT'], rows, { color: ctx.color })}\n`);
      }
      return 0;
    }

    if (action === 'toggle') {
      const id = parsed.positionals[2];
      if (!id) {
        ctx.io.stderr('Gunakan: relayhub sources toggle <sourceId>\n');
        return 2;
      }
      const { sources } = await rt.client.listSources();
      const target = sources.find((s) => s.id === id || s.id.startsWith(id));
      if (!target) {
        ctx.io.stderr(`Source tidak ditemukan: ${id}\n`);
        return 1;
      }
      const res = await rt.client.updateSource(target.id, { enabled: !target.enabled });
      if (ctx.json) ctx.printJson(res);
      else ctx.io.stdout(`Source ${res.source.name}: ${res.source.enabled ? 'AKTIF' : 'JEDA'}\n`);
      return 0;
    }

    if (action === 'rm' || action === 'delete') {
      const id = parsed.positionals[2];
      if (!id) {
        ctx.io.stderr('Gunakan: relayhub sources rm <sourceId>\n');
        return 2;
      }
      const { sources } = await rt.client.listSources();
      const target = findByPrefix(sources, id);
      if (!target) {
        ctx.io.stderr(`Source tidak ditemukan: ${id}\n`);
        return 1;
      }
      const res = await rt.client.deleteSource(target.id);
      if (ctx.json) ctx.printJson(res);
      else ctx.io.stdout(`Source ${target.id} dihapus.\n`);
      return 0;
    }

    ctx.io.stderr(`Subcommand sources tidak dikenal: ${action}\n`);
    return 2;
  } finally {
    await rt.close();
  }
}

export async function runDestCommand(parsed: ParsedArgs, ctx: CommandContext): Promise<number> {
  const action = parsed.positionals[1] ?? 'list';
  const rt = await ctx.openRuntime({ startLoops: false });
  try {
    if (action === 'list') {
      const { destinations } = await rt.client.listDestinations();
      if (ctx.json) {
        ctx.printJson({ destinations });
      } else if (destinations.length === 0) {
        ctx.io.stdout('Belum ada destination pada workspace ini.\n');
      } else {
        const rows = destinations.map((d) => [
          d.id.slice(0, 10),
          d.type,
          d.name,
          d.waAccountId ?? '-',
          d.watermarkMode,
          d.enabled ? formatStatusBadge('AKTIF', ctx.color) : formatStatusBadge('JEDA', ctx.color),
        ]);
        ctx.io.stdout(
          `${formatTable(['ID', 'TYPE', 'NAME', 'WA ACC', 'WM', 'STATUS'], rows, { color: ctx.color })}\n`
        );
      }
      return 0;
    }

    if (action === 'add') {
      const type = getStringFlag(parsed.flags, 'type') as DestinationType | undefined;
      const name = getStringFlag(parsed.flags, 'name');
      const target = getStringFlag(parsed.flags, 'target') ?? parsed.positionals[2] ?? '';
      if (!type && !name && !target && !getStringFlag(parsed.flags, 'config') && canUseClackPrompts(ctx)) {
        p.intro(formatClackIntroTitle(ctx.color, 'Tambah Tujuan Baru'));
        try {
          await runInteractiveDestAdd(rt, ctx.color);
          p.outro('Tujuan selesai dikonfigurasi.');
          return 0;
        } catch (err) {
          if (err instanceof ClackCancelError) return 0;
          throw err;
        }
      }
      if (!type || !name) {
        ctx.io.stderr(
          'Gunakan: relayhub dest add --type <whatsapp-channel|whatsapp-group|telegram|discord|webhook-out> --name <label> --target <jid/url> [--account <id>]\n'
        );
        return 2;
      }
      const config = buildDestinationConfig(type, target, parsed);
      const res = await rt.client.createDestination({
        type,
        name,
        config,
        waAccountId: getStringFlag(parsed.flags, 'account'),
        watermarkMode: getStringFlag(parsed.flags, 'watermark-mode') as DestinationWatermarkMode | undefined,
      });
      if (ctx.json) ctx.printJson(res);
      else ctx.io.stdout(`Destination dibuat: ${res.destination.id} (${res.destination.type} · ${res.destination.name})\n`);
      return 0;
    }

    if (action === 'test') {
      const id = parsed.positionals[2];
      if (!id) {
        ctx.io.stderr('Gunakan: relayhub dest test <destId> [--text "Halo"]\n');
        return 2;
      }
      const { destinations } = await rt.client.listDestinations();
      const target = destinations.find((d) => d.id === id || d.id.startsWith(id));
      if (!target) {
        ctx.io.stderr(`Destination tidak ditemukan: ${id}\n`);
        return 1;
      }
      if (
        rt.mode === 'embedded' &&
        (target.type === 'whatsapp-channel' || target.type === 'whatsapp-group')
      ) {
        await rt.waitForWhatsAppConnected(target.waAccountId || 'primary');
      }
      const res = await rt.client.testDestination(target.id, getStringFlag(parsed.flags, 'text'));
      if (ctx.json) ctx.printJson(res);
      else ctx.io.stdout(`Tes kirim berhasil (${res.externalMessageId}).\n`);
      return 0;
    }

    if (action === 'toggle') {
      const id = parsed.positionals[2];
      if (!id) {
        ctx.io.stderr('Gunakan: relayhub dest toggle <destId>\n');
        return 2;
      }
      const { destinations } = await rt.client.listDestinations();
      const target = destinations.find((d) => d.id === id || d.id.startsWith(id));
      if (!target) {
        ctx.io.stderr(`Destination tidak ditemukan: ${id}\n`);
        return 1;
      }
      const res = await rt.client.updateDestination(target.id, { enabled: !target.enabled });
      if (ctx.json) ctx.printJson(res);
      else ctx.io.stdout(`Destination ${res.destination.name}: ${res.destination.enabled ? 'AKTIF' : 'JEDA'}\n`);
      return 0;
    }

    if (action === 'rm' || action === 'delete') {
      const id = parsed.positionals[2];
      if (!id) {
        ctx.io.stderr('Gunakan: relayhub dest rm <destId>\n');
        return 2;
      }
      const { destinations } = await rt.client.listDestinations();
      const target = findByPrefix(destinations, id);
      if (!target) {
        ctx.io.stderr(`Destination tidak ditemukan: ${id}\n`);
        return 1;
      }
      const res = await rt.client.deleteDestination(target.id);
      if (ctx.json) ctx.printJson(res);
      else ctx.io.stdout(`Destination ${target.id} dihapus.\n`);
      return 0;
    }

    ctx.io.stderr(`Subcommand dest tidak dikenal: ${action}\n`);
    return 2;
  } finally {
    await rt.close();
  }
}

export async function runRoutesCommand(parsed: ParsedArgs, ctx: CommandContext): Promise<number> {
  const action = parsed.positionals[1] ?? 'list';
  const rt = await ctx.openRuntime({ startLoops: false });
  try {
    if (action === 'list') {
      const [{ routes }, { sources }, { destinations }] = await Promise.all([
        rt.client.listRoutes(),
        rt.client.listSources(),
        rt.client.listDestinations(),
      ]);
      if (ctx.json) {
        ctx.printJson({ routes });
      } else if (routes.length === 0) {
        ctx.io.stdout('Belum ada route pada workspace ini.\n');
      } else {
        const srcMap = new Map(sources.map((x) => [x.id, x.name]));
        const dstMap = new Map(destinations.map((x) => [x.id, x.name]));
        const s = ansi(ctx.color);
        const rows = routes.map((r) => [
          r.id.slice(0, 10),
          srcMap.get(r.sourceId) ?? r.sourceId.slice(0, 10),
          dstMap.get(r.destinationId) ?? r.destinationId.slice(0, 10),
          r.autoPublish ? s.live('AUTO') : s.warn('DRAFT'),
          r.enabled ? formatStatusBadge('AKTIF', ctx.color) : formatStatusBadge('JEDA', ctx.color),
        ]);
        ctx.io.stdout(
          `${formatTable(['ID', 'SOURCE', 'DESTINATION', 'PUBLISH', 'STATUS'], rows, { color: ctx.color })}\n`
        );
      }
      return 0;
    }

    if (action === 'add') {
      const sourceId = getStringFlag(parsed.flags, 'source');
      const destinationId = getStringFlag(parsed.flags, 'dest', 'destination');
      if (!sourceId || !destinationId) {
        ctx.io.stderr('Gunakan: relayhub routes add --source <id> --dest <id> [--template "{{text}}"] [--draft]\n');
        return 2;
      }
      const filtersRaw = getStringFlag(parsed.flags, 'filters-json');
      const filters = filtersRaw ? (JSON.parse(filtersRaw) as Partial<RouteFilters>) : undefined;
      const res = await rt.client.createRoute({
        sourceId,
        destinationId,
        autoPublish: !getBoolFlag(parsed.flags, 'draft'),
        template: getStringFlag(parsed.flags, 'template'),
        filters,
      });
      if (ctx.json) ctx.printJson(res);
      else ctx.io.stdout(`Route dibuat: ${res.route.id}\n`);
      return 0;
    }

    if (action === 'batch') {
      const srcList = (getStringFlag(parsed.flags, 'sources') ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const dstList = (getStringFlag(parsed.flags, 'dests') ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (srcList.length === 0 || dstList.length === 0) {
        ctx.io.stderr('Gunakan: relayhub routes batch --sources id1,id2 --dests d1,d2 [--draft]\n');
        return 2;
      }
      const res = await rt.client.batchCreateRoutes({
        sourceIds: srcList,
        destinationIds: dstList,
        autoPublish: !getBoolFlag(parsed.flags, 'draft'),
        template: getStringFlag(parsed.flags, 'template'),
      });
      if (ctx.json) ctx.printJson(res);
      else ctx.io.stdout(`Batch route selesai: ${res.created.length} dibuat, ${res.skippedExisting} sudah ada.\n`);
      return 0;
    }

    if (action === 'edit') {
      const id = parsed.positionals[2];
      if (!id) {
        ctx.io.stderr('Gunakan: relayhub routes edit <routeId> [--template "..."] [--filters-json \'{"mediaOnly":true}\']\n');
        return 2;
      }
      const { routes } = await rt.client.listRoutes();
      const target = findByPrefix(routes, id);
      if (!target) {
        ctx.io.stderr(`Route tidak ditemukan: ${id}\n`);
        return 1;
      }
      const template = getStringFlag(parsed.flags, 'template');
      const filtersRaw = getStringFlag(parsed.flags, 'filters-json');
      const filters = filtersRaw ? (JSON.parse(filtersRaw) as Partial<RouteFilters>) : undefined;
      const res = await rt.client.updateRoute(target.id, { template, filters });
      if (ctx.json) ctx.printJson(res);
      else ctx.io.stdout(`Route ${res.route.id} diperbarui.\n`);
      return 0;
    }

    if (action === 'toggle') {
      const id = parsed.positionals[2];
      if (!id) {
        ctx.io.stderr('Gunakan: relayhub routes toggle <routeId>\n');
        return 2;
      }
      const { routes } = await rt.client.listRoutes();
      const target = routes.find((r) => r.id === id || r.id.startsWith(id));
      if (!target) {
        ctx.io.stderr(`Route tidak ditemukan: ${id}\n`);
        return 1;
      }
      const res = await rt.client.updateRoute(target.id, { enabled: !target.enabled });
      if (ctx.json) ctx.printJson(res);
      else ctx.io.stdout(`Route ${res.route.id}: ${res.route.enabled ? 'AKTIF' : 'JEDA'}\n`);
      return 0;
    }

    if (action === 'rm' || action === 'delete') {
      const id = parsed.positionals[2];
      if (!id) {
        ctx.io.stderr('Gunakan: relayhub routes rm <routeId>\n');
        return 2;
      }
      const { routes } = await rt.client.listRoutes();
      const target = findByPrefix(routes, id);
      if (!target) {
        ctx.io.stderr(`Route tidak ditemukan: ${id}\n`);
        return 1;
      }
      const res = await rt.client.deleteRoute(target.id);
      if (ctx.json) ctx.printJson(res);
      else ctx.io.stdout(`Route ${target.id} dihapus.\n`);
      return 0;
    }

    ctx.io.stderr(`Subcommand routes tidak dikenal: ${action}\n`);
    return 2;
  } finally {
    await rt.close();
  }
}
