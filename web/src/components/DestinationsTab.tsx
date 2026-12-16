import { useCallback, useEffect, useMemo, useState, type FormEvent, type KeyboardEvent } from 'react';
import {
  ArrowUpRight,
  Check,
  ChevronRight,
  Copy,
  Edit3,
  GitBranch,
  Image as ImageIcon,
  Link2,
  Plus,
  QrCode,
  Search,
  Send,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type {
  DestinationHashtagMode,
  DestinationRecord,
  DestinationType,
  DestinationWatermarkMode,
  RouteRecord,
  WatermarkConfig,
  WhatsAppAccountRecord,
  WhatsAppChannelInfo,
  WhatsAppGroupInfo,
  WhatsAppSessionStatus,
} from '../../../src/shared/types';
import { api } from '../api';
import { Drawer } from './Drawer';
import { PlatformIcon } from './PlatformIcon';
import { PrivacyValue } from './PrivacyValue';
import { RefreshButton } from './RefreshButton';
import { WatermarkStudio } from './WatermarkStudio';

interface DestinationsTabProps {
  destinations: DestinationRecord[];
  routes: RouteRecord[];
  waAccounts: WhatsAppAccountRecord[];
  whatsappStatus: WhatsAppSessionStatus | null;
  privacyHidden: boolean;
  onOpenQr: (accountId?: string) => void;
  onNavigateRoutes: () => void;
  onReload: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

const DEFAULT_CUSTOM_WM: WatermarkConfig = {
  enabled: true,
  applyToVideo: true,
  mode: 'text',
  text: '@saluran_khusus',
  logoFilename: '',
  logoScale: 4,
  fontFamily: 'sans',
  position: 'bottom-right',
  opacity: 0.8,
  size: 4,
  color: '#FFFFFF',
  bgEnabled: true,
  backdropStyle: 'pill',
  pillColor: '',
  shadowEnabled: true,
  tileSpacing: 5,
  padding: 20,
  rotation: 0,
};

function normalizeCustomWatermark(raw?: Partial<WatermarkConfig> | null): WatermarkConfig {
  return {
    ...DEFAULT_CUSTOM_WM,
    ...(raw ?? {}),
    enabled: true,
    text: typeof raw?.text === 'string' ? raw.text : DEFAULT_CUSTOM_WM.text,
    color:
      typeof raw?.color === 'string' && raw.color.trim()
        ? raw.color
        : DEFAULT_CUSTOM_WM.color,
    opacity:
      typeof raw?.opacity === 'number' && Number.isFinite(raw.opacity)
        ? raw.opacity
        : DEFAULT_CUSTOM_WM.opacity,
    size:
      typeof raw?.size === 'number' && Number.isFinite(raw.size)
        ? raw.size
        : DEFAULT_CUSTOM_WM.size,
    padding:
      typeof raw?.padding === 'number' && Number.isFinite(raw.padding)
        ? raw.padding
        : DEFAULT_CUSTOM_WM.padding,
    rotation:
      typeof raw?.rotation === 'number' && Number.isFinite(raw.rotation)
        ? raw.rotation
        : DEFAULT_CUSTOM_WM.rotation,
  };
}

const PLATFORM_META: Record<
  DestinationType,
  {
    label: string;
    shortLabel: string;
    caption: string;
    modeTag: string;
    helpNote: string;
    idLabel: string;
  }
> = {
  'whatsapp-channel': {
    label: 'Saluran WhatsApp',
    shortLabel: 'Saluran WA',
    caption: 'Broadcast otomatis ke WhatsApp Channel',
    modeTag: '@newsletter',
    helpNote: 'Tempel link undangan saluran lalu klik Cek Link, atau pakai Pindai Saluran di halaman utama.',
    idLabel: 'JID',
  },
  'whatsapp-group': {
    label: 'Grup WhatsApp',
    shortLabel: 'Grup WA',
    caption: 'Kirim teks, foto & video ke grup komunitas',
    modeTag: '@g.us',
    helpNote: 'Gunakan tombol Pindai Grup untuk memilih grup yang sudah diikuti akun WhatsApp tanpa mengetik JID manual.',
    idLabel: 'GRUP',
  },
  telegram: {
    label: 'Telegram Channel',
    shortLabel: 'Telegram',
    caption: 'Posting otomatis lewat Telegram Bot API',
    modeTag: 'Bot Token',
    helpNote: 'Tambahkan bot sebagai Admin di channel atau grup tujuan lalu masukkan Bot Token dan @username / Chat ID.',
    idLabel: 'Chat',
  },
  discord: {
    label: 'Discord Webhook',
    shortLabel: 'Discord',
    caption: 'Kirim pesan & lampiran ke channel server',
    modeTag: 'Webhook',
    helpNote: 'Buat Webhook di Pengaturan Channel Discord → Integrations → Webhooks, lalu tempel URL-nya di sini.',
    idLabel: 'Hook',
  },
  'webhook-out': {
    label: 'Outbound Webhook',
    shortLabel: 'Webhook',
    caption: 'Push payload JSON ke n8n, Make, Zapier, atau server kustom',
    modeTag: 'POST JSON',
    helpNote: 'RelayHub mengirim JSON terstandar berisi teks, link, metadata, dan lampiran ke endpoint HTTP tujuan.',
    idLabel: 'URL',
  },
};

const DESTINATION_PLATFORMS: readonly DestinationType[] = [
  'whatsapp-channel',
  'whatsapp-group',
  'telegram',
  'discord',
  'webhook-out',
];

export function DestinationsTab({
  destinations,
  routes,
  waAccounts,
  whatsappStatus,
  privacyHidden,
  onOpenQr,
  onNavigateRoutes,
  onReload,
  onNotify,
}: DestinationsTabProps) {
  const primaryWaId = waAccounts[0]?.id ?? 'primary';

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingDestId, setEditingDestId] = useState<string | null>(null);
  const [type, setType] = useState<DestinationType>('whatsapp-channel');
  const [name, setName] = useState('');
  const [waAccountId, setWaAccountId] = useState(primaryWaId);
  const [channelJid, setChannelJid] = useState('');
  const [groupJid, setGroupJid] = useState('');
  const [botToken, setBotToken] = useState('');
  const [chatId, setChatId] = useState('');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [outWebhookUrl, setOutWebhookUrl] = useState('');
  const [outSecretHeader, setOutSecretHeader] = useState('X-RelayHub-Secret');
  const [outSecretValue, setOutSecretValue] = useState('');
  const [watermarkMode, setWatermarkMode] = useState<DestinationWatermarkMode>('inherit');
  const [customWm, setCustomWm] = useState<WatermarkConfig>(DEFAULT_CUSTOM_WM);
  const [hashtagMode, setHashtagMode] = useState<DestinationHashtagMode>('inherit');
  const [hashtagAllowlistText, setHashtagAllowlistText] = useState('');

  const [filterType, setFilterType] = useState<'' | DestinationType>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [showSavedDiscovered, setShowSavedDiscovered] = useState(false);
  const [scanAccountId, setScanAccountId] = useState(primaryWaId);

  useEffect(() => {
    if (waAccounts.length === 0) return;
    if (!waAccounts.some((a) => a.id === scanAccountId)) {
      setScanAccountId(waAccounts[0].id);
      setHasDiscovered(false);
      setDiscoveredChannels([]);
      setDiscoveredGroups([]);
    }
    if (!waAccounts.some((a) => a.id === waAccountId)) {
      setWaAccountId(waAccounts[0].id);
    }
  }, [waAccounts, scanAccountId, waAccountId]);

  const [discoveredChannels, setDiscoveredChannels] = useState<WhatsAppChannelInfo[]>([]);
  const [discoveredGroups, setDiscoveredGroups] = useState<WhatsAppGroupInfo[]>([]);
  const [hasDiscovered, setHasDiscovered] = useState(false);
  const [discovering, setDiscovering] = useState(false);
  const [discoveringGroups, setDiscoveringGroups] = useState(false);
  const [addingAllWa, setAddingAllWa] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [savingWatermarkOnly, setSavingWatermarkOnly] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const activeScanAcc = waAccounts.find((a) => a.id === scanAccountId);
  const isWaConnected = activeScanAcc
    ? activeScanAcc.status === 'CONNECTED'
    : whatsappStatus?.status === 'CONNECTED';

  const waAccountMap = useMemo(
    () => new Map(waAccounts.map((a) => [a.id, a])),
    [waAccounts]
  );

  const editingDest = useMemo(
    () => (editingDestId ? destinations.find((d) => d.id === editingDestId) ?? null : null),
    [destinations, editingDestId]
  );

  function getWaHealth(accountId: string) {
    const acc = waAccountMap.get(accountId);
    const status =
      acc?.status ??
      (accountId === primaryWaId || waAccounts.length <= 1 ? whatsappStatus?.status : undefined) ??
      'DISCONNECTED';
    const online = status === 'CONNECTED';
    const connecting = status === 'CONNECTING' || status === 'SCAN_QR';
    return {
      acc,
      status,
      online,
      connecting,
      accountId: acc?.id ?? accountId ?? primaryWaId,
      label: acc?.label ?? 'WhatsApp',
      statusLabel: online
        ? 'Online'
        : status === 'SCAN_QR'
          ? 'Perlu QR'
          : status === 'CONNECTING'
            ? 'Menyambung'
            : 'Offline',
    };
  }

  const savedChannelJids = useMemo(
    () =>
      new Set(
        destinations
          .filter((d) => d.type === 'whatsapp-channel')
          .map((d) => String((d.config as { channelJid?: string }).channelJid ?? '').trim())
      ),
    [destinations]
  );

  const savedGroupJids = useMemo(
    () =>
      new Set(
        destinations
          .filter((d) => d.type === 'whatsapp-group')
          .map((d) => String((d.config as { groupJid?: string }).groupJid ?? '').trim())
      ),
    [destinations]
  );

  const routeCountByDest = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of routes) {
      map.set(r.destinationId, (map.get(r.destinationId) ?? 0) + 1);
    }
    return map;
  }, [routes]);

  const counts = useMemo(
    () => ({
      total: destinations.length,
      active: destinations.filter((d) => d.enabled).length,
      wa: destinations.filter((d) => d.type === 'whatsapp-channel').length,
      waGroup: destinations.filter((d) => d.type === 'whatsapp-group').length,
      tg: destinations.filter((d) => d.type === 'telegram').length,
      dc: destinations.filter((d) => d.type === 'discord').length,
      wh: destinations.filter((d) => d.type === 'webhook-out').length,
    }),
    [destinations]
  );

  const unsavedDiscovered = useMemo(
    () => discoveredChannels.filter((ch) => !savedChannelJids.has(ch.id)),
    [discoveredChannels, savedChannelJids]
  );

  const unsavedGroups = useMemo(
    () => discoveredGroups.filter((g) => !savedGroupJids.has(g.id)),
    [discoveredGroups, savedGroupJids]
  );

  const visibleDiscovered = showSavedDiscovered ? discoveredChannels : unsavedDiscovered;

  const filteredDestinations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return destinations.filter((d) => {
      if (filterType && d.type !== filterType) return false;
      if (!q) return true;
      const summary =
        d.type === 'whatsapp-channel'
          ? String((d.config as { channelJid?: string }).channelJid ?? '')
          : d.type === 'whatsapp-group'
            ? String((d.config as { groupJid?: string }).groupJid ?? '')
            : d.type === 'telegram'
              ? String((d.config as { chatId?: string }).chatId ?? '')
              : d.type === 'webhook-out'
                ? String((d.config as { url?: string }).url ?? '')
                : 'discord webhook';
      return d.name.toLowerCase().includes(q) || summary.toLowerCase().includes(q);
    });
  }, [destinations, filterType, searchQuery]);

  const discoverChannels = useCallback(
    async (silentIfEmpty = false) => {
      if (!isWaConnected) {
        if (!silentIfEmpty) {
          onNotify('Hubungkan WhatsApp lewat Scan QR terlebih dahulu.', true);
          onOpenQr(scanAccountId);
        }
        return;
      }

      setDiscovering(true);
      try {
        const res = await api.listWaAccountChannels(scanAccountId);
        const list = Array.isArray(res.channels) ? res.channels : [];
        setDiscoveredChannels(list);
        setHasDiscovered(true);
        if (!silentIfEmpty) {
          if (list.length === 0) {
            onNotify(
              'Tidak ditemukan saluran Owner/Admin otomatis. Tempel link saluran lewat "Tambah Tujuan".',
              true
            );
          } else {
            onNotify(`Ditemukan ${list.length} Saluran WhatsApp.`);
          }
        }
      } catch (err) {
        if (!silentIfEmpty) {
          onNotify(err instanceof Error ? err.message : String(err), true);
        }
      } finally {
        setDiscovering(false);
      }
    },
    [isWaConnected, onNotify, onOpenQr, scanAccountId]
  );

  const discoverGroups = useCallback(async () => {
    if (!isWaConnected) {
      onNotify('Hubungkan WhatsApp lewat Scan QR terlebih dahulu.', true);
      onOpenQr(scanAccountId);
      return;
    }

    setDiscoveringGroups(true);
    try {
      const res = await api.listWaAccountGroups(scanAccountId);
      const list = Array.isArray(res.groups) ? res.groups : [];
      setDiscoveredGroups(list);
      if (list.length === 0) {
        onNotify('Belum ada Grup WhatsApp terdeteksi pada akun ini.', true);
      } else {
        onNotify(`Ditemukan ${list.length} Grup WhatsApp.`);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setDiscoveringGroups(false);
    }
  }, [isWaConnected, onNotify, onOpenQr, scanAccountId]);

  useEffect(() => {
    if (isWaConnected && !hasDiscovered) {
      void discoverChannels(true);
    }
  }, [isWaConnected, hasDiscovered, discoverChannels]);

  function openCreateDrawer(defaultType: DestinationType = 'whatsapp-channel') {
    setEditingDestId(null);
    setType(defaultType);
    setName('');
    setWaAccountId(scanAccountId || primaryWaId);
    setChannelJid('');
    setGroupJid('');
    setBotToken('');
    setChatId('');
    setWebhookUrl('');
    setOutWebhookUrl('');
    setOutSecretHeader('X-RelayHub-Secret');
    setOutSecretValue('');
    setWatermarkMode('inherit');
    setCustomWm(DEFAULT_CUSTOM_WM);
    setHashtagMode('inherit');
    setHashtagAllowlistText('');
    setDrawerOpen(true);
  }

  function openEditDrawer(dest: DestinationRecord) {
    setEditingDestId(dest.id);
    setType(dest.type);
    setName(dest.name);
    setWaAccountId(dest.waAccountId || primaryWaId);
    setWatermarkMode(dest.watermarkMode || 'inherit');
    setCustomWm(normalizeCustomWatermark(dest.watermarkConfig));
    setHashtagMode(dest.hashtagMode ?? 'inherit');
    setHashtagAllowlistText((dest.hashtagAllowlist ?? []).join(', '));
    setChannelJid(String((dest.config as { channelJid?: string }).channelJid ?? ''));
    setGroupJid(String((dest.config as { groupJid?: string }).groupJid ?? ''));
    setBotToken(String((dest.config as { botToken?: string }).botToken ?? ''));
    setChatId(String((dest.config as { chatId?: string }).chatId ?? ''));
    setWebhookUrl(String((dest.config as { webhookUrl?: string }).webhookUrl ?? ''));
    setOutWebhookUrl(String((dest.config as { url?: string }).url ?? ''));
    setOutSecretHeader(String((dest.config as { secretHeader?: string }).secretHeader ?? 'X-RelayHub-Secret'));
    setOutSecretValue(String((dest.config as { secretValue?: string }).secretValue ?? ''));
    setDrawerOpen(true);
  }

  function handleSelectWatermarkMode(nextMode: DestinationWatermarkMode) {
    if (nextMode === 'custom') {
      setCustomWm((prev) => normalizeCustomWatermark(prev));
    }
    setWatermarkMode(nextMode);
  }

  async function handleSaveCustomWatermarkOnly() {
    if (!editingDestId) return;
    setSavingWatermarkOnly(true);
    try {
      const normalized = normalizeCustomWatermark(customWm);
      await api.updateDestination(editingDestId, {
        watermarkMode: 'custom',
        watermarkConfig: normalized,
      });
      setCustomWm(normalized);
      onNotify(`Watermark khusus untuk "${name.trim() || 'tujuan ini'}" tersimpan.`);
      onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSavingWatermarkOnly(false);
    }
  }

  function handleCardKeyDown(e: KeyboardEvent<HTMLDivElement>, dest: DestinationRecord) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openEditDrawer(dest);
    }
  }

  async function handleQuickAddChannel(ch: WhatsAppChannelInfo) {
    setBusyId(ch.id);
    try {
      await api.createDestination({
        type: 'whatsapp-channel',
        name: ch.name,
        waAccountId: scanAccountId,
        config: { channelJid: ch.id, channelName: ch.name },
      });
      onNotify(`Saluran "${ch.name}" ditambahkan.`);
      onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyId(null);
    }
  }

  async function handleQuickAddGroup(g: WhatsAppGroupInfo) {
    setBusyId(g.id);
    try {
      await api.createDestination({
        type: 'whatsapp-group',
        name: g.name,
        waAccountId: scanAccountId,
        config: { groupJid: g.id, groupName: g.name },
      });
      onNotify(`Grup WA "${g.name}" ditambahkan.`);
      onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyId(null);
    }
  }

  async function handleAddAllDiscovered() {
    if (unsavedDiscovered.length === 0) return;
    setAddingAllWa(true);
    let added = 0;
    try {
      for (const ch of unsavedDiscovered) {
        await api.createDestination({
          type: 'whatsapp-channel',
          name: ch.name,
          waAccountId: scanAccountId,
          config: { channelJid: ch.id, channelName: ch.name },
        });
        added += 1;
      }
      onNotify(`${added} Saluran WhatsApp berhasil ditambahkan sekaligus.`);
      onReload();
    } catch (err) {
      onNotify(
        `Berhasil ${added} saluran, sebagian gagal: ${err instanceof Error ? err.message : String(err)}`,
        true
      );
      if (added > 0) onReload();
    } finally {
      setAddingAllWa(false);
    }
  }

  async function handleResolveChannelLink() {
    if (!channelJid.trim()) {
      onNotify('Masukkan link undangan saluran atau JID @newsletter dulu.', true);
      return;
    }
    setResolving(true);
    try {
      const { channel } = await api.resolveWhatsAppChannel(channelJid.trim(), waAccountId);
      setChannelJid(channel.id);
      if (!name.trim()) setName(channel.name);
      onNotify(`Saluran ditemukan: "${channel.name}" (${channel.id}).`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setResolving(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const config =
        type === 'whatsapp-channel'
          ? { channelJid: channelJid.trim() }
          : type === 'whatsapp-group'
            ? { groupJid: groupJid.trim() }
            : type === 'telegram'
              ? { botToken: botToken.trim(), chatId: chatId.trim() }
              : type === 'webhook-out'
                ? {
                    url: outWebhookUrl.trim(),
                    secretHeader: outSecretHeader.trim() || undefined,
                    secretValue: outSecretValue.trim() || undefined,
                  }
                : { webhookUrl: webhookUrl.trim() };

      const wmPayload =
        watermarkMode === 'custom' ? normalizeCustomWatermark(customWm) : null;
      const hashtagAllowlist = hashtagAllowlistText
        .split(',')
        .map((s) => s.trim().replace(/^#+/, '').trim())
        .filter(Boolean);

      if (editingDestId) {
        await api.updateDestination(editingDestId, {
          name: name.trim(),
          config,
          waAccountId,
          watermarkMode,
          watermarkConfig: wmPayload,
          hashtagMode,
          hashtagAllowlist,
        });
        onNotify(`Tujuan "${name.trim()}" diperbarui.`);
      } else {
        await api.createDestination({
          type,
          name: name.trim(),
          config,
          waAccountId,
          watermarkMode,
          watermarkConfig: wmPayload,
          hashtagMode,
          hashtagAllowlist,
        });
        onNotify('Tujuan disimpan.');
      }

      setEditingDestId(null);
      setDrawerOpen(false);
      onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleEnabled(dest: DestinationRecord) {
    setBusyId(dest.id);
    try {
      await api.updateDestination(dest.id, { enabled: !dest.enabled });
      onNotify(dest.enabled ? `"${dest.name}" dijeda.` : `"${dest.name}" diaktifkan kembali.`);
      onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyId(null);
    }
  }

  async function handleTestSend(dest: DestinationRecord) {
    setBusyId(dest.id);
    try {
      const res = await api.testDestination(dest.id);
      onNotify(`Pesan tes terkirim ke "${dest.name}" (ID: ${res.externalMessageId}).`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(dest: DestinationRecord) {
    if (!window.confirm(`Hapus tujuan "${dest.name}"?`)) return;
    setBusyId(dest.id);
    try {
      await api.deleteDestination(dest.id);
      if (editingDestId === dest.id) {
        setDrawerOpen(false);
        setEditingDestId(null);
      }
      onNotify(`Tujuan ${dest.name} dihapus.`);
      onReload();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setBusyId(null);
    }
  }

  async function handleCopyId(id: string, value: string) {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1600);
      onNotify('ID tujuan disalin ke clipboard.');
    } catch {
      onNotify('Gagal menyalin ke clipboard.', true);
    }
  }

  const filterTabs: Array<{
    value: '' | DestinationType;
    label: string;
    count: number;
    platform?: DestinationType;
  }> = [
    { value: '', label: 'Semua', count: counts.total },
    { value: 'whatsapp-channel', label: 'Saluran WA', count: counts.wa, platform: 'whatsapp-channel' },
    { value: 'whatsapp-group', label: 'Grup WA', count: counts.waGroup, platform: 'whatsapp-group' },
    { value: 'telegram', label: 'Telegram', count: counts.tg, platform: 'telegram' },
    { value: 'discord', label: 'Discord', count: counts.dc, platform: 'discord' },
    { value: 'webhook-out', label: 'Webhook', count: counts.wh, platform: 'webhook-out' },
  ];

  return (
    <div className="space-y-5">
      {/* Compact Header */}
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-semibold tracking-[-0.03em] text-[var(--fg-primary)]">
              Destinations
            </h1>
            {counts.total > 0 && (
              <span className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2.5 py-0.5 font-mono text-[11px] tabular-nums text-[var(--fg-secondary)]">
                {counts.active}/{counts.total} aktif
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-[var(--fg-secondary)]">
            Saluran WA, Grup WA, Telegram, Discord, dan Outbound Webhook dengan override watermark per tujuan.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {waAccounts.length > 1 && (
            <select
              value={scanAccountId}
              onChange={(e) => {
                setScanAccountId(e.target.value);
                setHasDiscovered(false);
              }}
              aria-label="Pilih akun WhatsApp untuk pemindaian"
              className="field-input !min-h-8 w-auto !py-1 text-xs"
            >
              {waAccounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.label}
                </option>
              ))}
            </select>
          )}
          <div className="inline-flex items-center overflow-hidden rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
            <RefreshButton
              onClick={() => discoverChannels(false)}
              loading={discovering}
              label={discovering ? 'Pindai...' : 'Pindai Saluran'}
              doneLabel="Terpindai"
              className="inline-flex min-h-8 items-center gap-1.5 border-r border-[var(--border-hairline)] px-2.5 text-xs font-medium text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
            />
            <RefreshButton
              onClick={discoverGroups}
              loading={discoveringGroups}
              label={discoveringGroups ? 'Pindai...' : 'Pindai Grup'}
              doneLabel="Terpindai"
              className="inline-flex min-h-8 items-center gap-1.5 px-2.5 text-xs font-medium text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--fg-primary)]"
            />
          </div>
          <button
            type="button"
            onClick={() => openCreateDrawer('whatsapp-channel')}
            className="btn-primary !min-h-8 whitespace-nowrap !px-3 !text-xs"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            Tambah Tujuan
          </button>
        </div>
      </div>

      {/* WhatsApp Offline Callout */}
      {!isWaConnected && whatsappStatus && (
        <div className="flex flex-col gap-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]">
              <PlatformIcon platform="whatsapp-channel" size={15} branded />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-medium text-[var(--fg-primary)]">
                WhatsApp workspace ini belum terhubung ({activeScanAcc?.status ?? whatsappStatus.status})
              </p>
              <p className="text-[11px] text-[var(--fg-secondary)]">
                Tautkan nomor WhatsApp khusus workspace ini untuk memindai daftar Saluran & Grup WA.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onOpenQr(scanAccountId)}
            className="btn-primary !min-h-8 shrink-0 !px-3 !text-xs"
          >
            <QrCode className="h-3.5 w-3.5" />
            Scan QR
          </button>
        </div>
      )}

      {/* Compact Auto-Discovery Shelf: Saluran WA */}
      {discoveredChannels.length > 0 && (unsavedDiscovered.length > 0 || showSavedDiscovered) && (
        <section className="surface-panel stagger-1 space-y-3.5 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="h-2 w-2 rounded-full bg-[var(--signal-live)] live-dot" />
              <h2 className="text-xs font-semibold text-[var(--fg-primary)]">
                {unsavedDiscovered.length > 0
                  ? `${unsavedDiscovered.length} Saluran WA Baru Siap Ditambahkan`
                  : `Semua ${discoveredChannels.length} Saluran WA Sudah Tersimpan`}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {discoveredChannels.length > unsavedDiscovered.length && (
                <button
                  type="button"
                  onClick={() => setShowSavedDiscovered((v) => !v)}
                  className="font-mono text-[11px] text-[var(--fg-secondary)] hover:text-[var(--fg-primary)] hover:underline"
                >
                  {showSavedDiscovered
                    ? 'Sembunyikan yg tersimpan'
                    : `Lihat semua (${discoveredChannels.length})`}
                </button>
              )}
              {unsavedDiscovered.length > 1 && (
                <button
                  type="button"
                  disabled={addingAllWa}
                  onClick={() => void handleAddAllDiscovered()}
                  className="btn-primary !min-h-7 !px-2.5 !text-[11px]"
                >
                  <Plus className="h-3 w-3" />
                  {addingAllWa ? 'Menambahkan...' : `Tambah Semua (${unsavedDiscovered.length})`}
                </button>
              )}
            </div>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {visibleDiscovered.map((ch) => {
              const alreadyAdded = savedChannelJids.has(ch.id);
              return (
                <div
                  key={ch.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2.5 transition-colors hover:border-[var(--border-strong)]"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <PlatformIcon platform="whatsapp-channel" size={13} branded />
                      <span className="truncate text-xs font-medium text-[var(--fg-primary)]">
                        {ch.name}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-2 font-mono text-[10px] text-[var(--fg-secondary)]">
                      {ch.role && (
                        <span className="rounded bg-[var(--signal-live-bg)] px-1.5 py-0.5 text-[var(--signal-live)]">
                          {ch.role}
                        </span>
                      )}
                      {typeof ch.subscribersCount === 'number' && (
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <Users className="h-2.5 w-2.5" />
                          {ch.subscribersCount.toLocaleString('id-ID')}
                        </span>
                      )}
                    </div>
                  </div>

                  {alreadyAdded ? (
                    <span className="inline-flex shrink-0 items-center gap-1 font-mono text-[10px] text-[var(--signal-live)]">
                      <Check className="h-3 w-3" />
                      Ada
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={busyId === ch.id || addingAllWa}
                      onClick={() => void handleQuickAddChannel(ch)}
                      className="btn-secondary !min-h-7 shrink-0 !px-2.5 !text-[11px]"
                    >
                      <Plus className="h-3 w-3" />
                      {busyId === ch.id ? '...' : 'Tambah'}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Auto-Discovery Shelf: Grup WA (@g.us) */}
      {unsavedGroups.length > 0 && (
        <section className="surface-panel space-y-3.5 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <Users className="h-3.5 w-3.5 text-[var(--signal-live)]" />
              <h2 className="text-xs font-semibold text-[var(--fg-primary)]">
                {unsavedGroups.length} Grup WhatsApp Terdeteksi
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setDiscoveredGroups([])}
              className="font-mono text-[11px] text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]"
            >
              Tutup
            </button>
          </div>

          <div className="grid max-h-60 gap-2.5 overflow-y-auto sm:grid-cols-2 lg:grid-cols-3">
            {unsavedGroups.map((g) => (
              <div
                key={g.id}
                className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2.5 transition-colors hover:border-[var(--border-strong)]"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <PlatformIcon platform="whatsapp-group" size={13} branded />
                    <span className="truncate text-xs font-medium text-[var(--fg-primary)]">
                      {g.name}
                    </span>
                  </div>
                  {typeof g.participantsCount === 'number' && (
                    <p className="mt-1 font-mono text-[10px] tabular-nums text-[var(--fg-secondary)]">
                      {g.participantsCount} anggota
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  disabled={busyId === g.id}
                  onClick={() => void handleQuickAddGroup(g)}
                  className="btn-secondary !min-h-7 shrink-0 !px-2.5 !text-[11px]"
                >
                  <Plus className="h-3 w-3" />
                  {busyId === g.id ? '...' : 'Tambah'}
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Interactive Platform Filter Tabs + Search */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          {filterTabs.map((tabItem) => {
            if (tabItem.value && tabItem.count === 0 && filterType !== tabItem.value) return null;
            const active = filterType === tabItem.value;
            return (
              <button
                key={tabItem.value || 'all'}
                type="button"
                aria-pressed={active}
                onClick={() => setFilterType(tabItem.value)}
                className={`inline-flex min-h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors ${
                  active
                    ? 'border-[var(--fg-primary)] bg-[var(--bg-active)] text-[var(--fg-primary)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--fg-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--fg-primary)]'
                }`}
              >
                {tabItem.platform && <PlatformIcon platform={tabItem.platform} size={13} branded />}
                <span>{tabItem.label}</span>
                <span className="font-mono text-[11px] tabular-nums opacity-75">{tabItem.count}</span>
              </button>
            );
          })}
        </div>

        {destinations.length > 0 && (
          <div className="relative w-full sm:w-60">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--fg-secondary)]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama atau ID saluran..."
              aria-label="Cari tujuan tersimpan"
              className="field-input !min-h-8 !py-1 !pr-7 !pl-8 text-xs"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Hapus pencarian"
                className="absolute top-1/2 right-2 -translate-y-1/2 text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* 2-Column Bento Destination Cards */}
      {filteredDestinations.length === 0 ? (
        <div className="surface-panel py-14 text-center">
          <p className="text-sm font-medium text-[var(--fg-primary)]">
            {destinations.length === 0
              ? 'Belum ada tujuan pengiriman tersimpan'
              : 'Tidak ada tujuan yang cocok dengan filter'}
          </p>
          <p className="mt-1 text-xs text-[var(--fg-secondary)]">
            {destinations.length === 0
              ? 'Tambahkan Saluran WA, Grup WA, Channel Telegram, Discord, atau Outbound Webhook.'
              : 'Coba ubah filter platform atau kata kunci pencarian.'}
          </p>
          {destinations.length === 0 && (
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <button
                type="button"
                onClick={() => openCreateDrawer('whatsapp-channel')}
                className="btn-primary !min-h-8 !text-xs"
              >
                <PlatformIcon platform="whatsapp-channel" size={13} branded />
                Saluran WA
              </button>
              <button
                type="button"
                onClick={() => openCreateDrawer('whatsapp-group')}
                className="btn-secondary !min-h-8 !text-xs"
              >
                <PlatformIcon platform="whatsapp-group" size={13} branded />
                Grup WA
              </button>
              <button
                type="button"
                onClick={() => openCreateDrawer('telegram')}
                className="btn-secondary !min-h-8 !text-xs"
              >
                <PlatformIcon platform="telegram" size={13} branded />
                Telegram
              </button>
              <button
                type="button"
                onClick={() => openCreateDrawer('webhook-out')}
                className="btn-secondary !min-h-8 !text-xs"
              >
                <PlatformIcon platform="webhook-out" size={13} branded />
                Webhook Out
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {filteredDestinations.map((d) => {
            const meta = PLATFORM_META[d.type] ?? PLATFORM_META.discord;
            const routeCount = routeCountByDest.get(d.id) ?? 0;
            const isWaDest = d.type === 'whatsapp-channel' || d.type === 'whatsapp-group';
            const waHealth = isWaDest ? getWaHealth(d.waAccountId) : null;
            const targetSummary =
              d.type === 'whatsapp-channel'
                ? String((d.config as { channelJid?: string }).channelJid ?? '')
                : d.type === 'whatsapp-group'
                  ? String((d.config as { groupJid?: string }).groupJid ?? '')
                  : d.type === 'telegram'
                    ? String((d.config as { chatId?: string }).chatId ?? '')
                    : d.type === 'webhook-out'
                      ? String((d.config as { url?: string }).url ?? '')
                      : 'Discord Webhook (Terenkripsi)';

            const copyableValue =
              d.type === 'whatsapp-channel'
                ? String((d.config as { channelJid?: string }).channelJid ?? '')
                : d.type === 'whatsapp-group'
                  ? String((d.config as { groupJid?: string }).groupJid ?? '')
                  : d.type === 'telegram'
                    ? String((d.config as { chatId?: string }).chatId ?? '')
                    : d.type === 'webhook-out'
                      ? String((d.config as { url?: string }).url ?? '')
                      : '';

            const showMetaTags =
              isWaDest || d.watermarkMode === 'custom' || d.watermarkMode === 'off';

            return (
              <article
                key={d.id}
                onClick={(e) => {
                  if ((e.target as HTMLElement).closest('button, a, input, select')) return;
                  openEditDrawer(d);
                }}
                className={`surface-panel flex cursor-pointer flex-col justify-between overflow-hidden transition-colors hover:border-[var(--border-strong)] ${
                  d.enabled ? '' : 'opacity-70'
                }`}
              >
                <div className="space-y-3 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => openEditDrawer(d)}
                      onKeyDown={(e) => handleCardKeyDown(e, d)}
                      aria-label={`Buka detail dan edit ${d.name}`}
                      className="-m-1 flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-lg p-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-[var(--fg-primary)]"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)]">
                        <PlatformIcon platform={d.type} size={17} branded />
                      </span>
                      <div className="min-w-0">
                        <h3 className="truncate text-sm font-semibold text-[var(--fg-primary)]">
                          {d.name}
                        </h3>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-[var(--fg-secondary)]">
                          <span>{meta.shortLabel}</span>
                          <span className="opacity-45">·</span>
                          <span
                            className={`inline-flex items-center gap-1 ${
                              d.enabled ? 'text-[var(--signal-live)]' : 'text-[var(--fg-secondary)]'
                            }`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                d.enabled ? 'bg-[var(--signal-live)]' : 'bg-[var(--fg-secondary)]'
                              }`}
                            />
                            {d.enabled ? 'Aktif' : 'Dijeda'}
                          </span>
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={d.enabled}
                      data-checked={d.enabled}
                      disabled={busyId === d.id}
                      onClick={() => void handleToggleEnabled(d)}
                      aria-label={d.enabled ? `Jeda ${d.name}` : `Aktifkan ${d.name}`}
                      className="toggle-switch shrink-0"
                    >
                      <span className="toggle-switch-knob" />
                    </button>
                  </div>

                  {/* Clean Identifier Row */}
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1.5">
                    <div className="flex min-w-0 items-center gap-2 font-mono text-xs">
                      <span className="shrink-0 rounded bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] uppercase text-[var(--fg-secondary)]">
                        {meta.idLabel}
                      </span>
                      <span className="min-w-0 truncate text-[var(--fg-secondary)]">
                        <PrivacyValue value={targetSummary} hidden={privacyHidden} label="ID tujuan" />
                      </span>
                    </div>

                    {copyableValue && !privacyHidden && (
                      <button
                        type="button"
                        onClick={() => void handleCopyId(d.id, copyableValue)}
                        aria-label={`Salin ID ${d.name}`}
                        title="Salin ID"
                        className="shrink-0 rounded p-1 text-[var(--fg-secondary)] transition-colors hover:bg-[var(--bg-active)] hover:text-[var(--fg-primary)]"
                      >
                        {copiedId === d.id ? (
                          <Check className="h-3.5 w-3.5 text-[var(--signal-live)]" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>
                    )}
                  </div>

                  {showMetaTags && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {waHealth && (
                        <>
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium ${
                              waHealth.online
                                ? 'border-[var(--signal-live-border)] bg-[var(--signal-live-bg)] text-[var(--signal-live)]'
                                : waHealth.connecting
                                  ? 'border-[var(--signal-warn-border)] bg-[var(--signal-warn-bg)] text-[var(--signal-warn)]'
                                  : 'border-[var(--signal-err-border)] bg-[var(--signal-err-bg)] text-[var(--signal-err)]'
                            }`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full ${
                                waHealth.online
                                  ? 'bg-[var(--signal-live)]'
                                  : waHealth.connecting
                                    ? 'bg-[var(--signal-warn)]'
                                    : 'bg-[var(--signal-err)]'
                              }`}
                            />
                            {waHealth.statusLabel}
                            {waAccounts.length > 1 && waHealth.acc ? ` · ${waHealth.acc.label}` : ''}
                          </span>
                          {!waHealth.online && (
                            <button
                              type="button"
                              onClick={() => onOpenQr(waHealth.accountId)}
                              className="inline-flex items-center gap-1 rounded-full border border-[var(--signal-warn-border)] bg-[var(--signal-warn-bg)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--signal-warn)] transition-colors hover:border-[var(--fg-primary)] hover:text-[var(--fg-primary)]"
                            >
                              <QrCode className="h-2.5 w-2.5" />
                              Scan QR
                            </button>
                          )}
                        </>
                      )}
                      {d.watermarkMode === 'custom' && (
                        <span className="inline-flex items-center gap-1 rounded border border-[var(--signal-live-border)] bg-[var(--signal-live-bg)] px-2 py-0.5 font-mono text-[10px] text-[var(--signal-live)]">
                          <ImageIcon className="h-2.5 w-2.5" />
                          Watermark Khusus
                        </span>
                      )}
                      {d.watermarkMode === 'off' && (
                        <span className="rounded border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-[10px] text-[var(--fg-secondary)]">
                          Tanpa Watermark
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Clean Card Footer */}
                <div className="flex items-center justify-between gap-2 border-t border-[var(--border-hairline)] px-4 py-2.5">
                  <button
                    type="button"
                    onClick={onNavigateRoutes}
                    className="inline-flex items-center gap-1.5 font-mono text-[11px] tabular-nums text-[var(--fg-secondary)] transition-colors hover:text-[var(--fg-primary)]"
                  >
                    <GitBranch className="h-3.5 w-3.5 shrink-0" />
                    <span>{routeCount > 0 ? `${routeCount} route` : '0 route'}</span>
                    <ArrowUpRight className="h-3 w-3 opacity-60" />
                  </button>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busyId === d.id}
                      onClick={() => void handleTestSend(d)}
                      className="btn-secondary !min-h-7 !px-2.5 !text-xs"
                    >
                      <Send className="h-3 w-3" />
                      {busyId === d.id ? 'Kirim...' : 'Tes Kirim'}
                    </button>
                    <button
                      type="button"
                      disabled={busyId === d.id}
                      onClick={() => openEditDrawer(d)}
                      className="btn-secondary !min-h-7 !px-2.5 !text-xs"
                    >
                      <Edit3 className="h-3 w-3" />
                      Detail / Edit
                      <ChevronRight className="h-3 w-3 opacity-70" />
                    </button>
                    <button
                      type="button"
                      disabled={busyId === d.id}
                      onClick={() => void handleDelete(d)}
                      className="btn-danger !min-h-7 !px-2"
                      aria-label={`Hapus ${d.name}`}
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Add / Inspect & Edit Destination Drawer */}
      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={editingDest ? editingDest.name : 'Tambah Tujuan'}
        subtitle={
          editingDest
            ? `${PLATFORM_META[type].label} · Kelola koneksi, watermark khusus, dan filter hashtag tujuan ini.`
            : 'Pilih platform pengiriman dan atur identitas tujuan serta preferensi watermark.'
        }
        wide
      >
        <form onSubmit={handleSubmit} className="space-y-5">
          {editingDest &&
            (() => {
              const isWaEdit = type === 'whatsapp-channel' || type === 'whatsapp-group';
              const waHealth = isWaEdit ? getWaHealth(waAccountId) : null;
              const routeCount = routeCountByDest.get(editingDest.id) ?? 0;

              return (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-medium ${
                        editingDest.enabled
                          ? 'border-[var(--signal-live-border)] bg-[var(--signal-live-bg)] text-[var(--signal-live)]'
                          : 'border-[var(--border-hairline)] bg-[var(--bg-elevated)] text-[var(--fg-secondary)]'
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          editingDest.enabled ? 'bg-[var(--signal-live)]' : 'bg-[var(--fg-secondary)]'
                        }`}
                      />
                      {editingDest.enabled ? 'Aktif' : 'Dijeda'}
                    </span>

                    {waHealth && (
                      <>
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-medium ${
                            waHealth.online
                              ? 'border-[var(--signal-live-border)] bg-[var(--signal-live-bg)] text-[var(--signal-live)]'
                              : waHealth.connecting
                                ? 'border-[var(--signal-warn-border)] bg-[var(--signal-warn-bg)] text-[var(--signal-warn)]'
                                : 'border-[var(--signal-err-border)] bg-[var(--signal-err-bg)] text-[var(--signal-err)]'
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              waHealth.online
                                ? 'bg-[var(--signal-live)]'
                                : waHealth.connecting
                                  ? 'bg-[var(--signal-warn)]'
                                  : 'bg-[var(--signal-err)]'
                            }`}
                          />
                          WA {waHealth.statusLabel}
                        </span>
                        {!waHealth.online && (
                          <button
                            type="button"
                            onClick={() => onOpenQr(waHealth.accountId)}
                            className="btn-secondary !min-h-7 !px-2.5 !text-[11px]"
                          >
                            <QrCode className="h-3 w-3" />
                            Scan QR
                          </button>
                        )}
                      </>
                    )}

                    <span className="font-mono text-[11px] tabular-nums text-[var(--fg-secondary)]">
                      {routeCount} route
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busyId === editingDest.id}
                      onClick={() => void handleTestSend(editingDest)}
                      className="btn-secondary !min-h-7 !px-2.5 !text-xs"
                    >
                      <Send className="h-3 w-3" />
                      {busyId === editingDest.id ? 'Mengirim...' : 'Tes Kirim'}
                    </button>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={editingDest.enabled}
                      data-checked={editingDest.enabled}
                      disabled={busyId === editingDest.id}
                      onClick={() => void handleToggleEnabled(editingDest)}
                      aria-label={editingDest.enabled ? `Jeda ${editingDest.name}` : `Aktifkan ${editingDest.name}`}
                      className="toggle-switch shrink-0"
                    >
                      <span className="toggle-switch-knob" />
                    </button>
                  </div>
                </div>
              );
            })()}
          {!editingDestId && (
            <div>
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-[var(--fg-secondary)]">Platform Tujuan</p>
                <span className="font-mono text-[11px] text-[var(--fg-secondary)]">5 platform tersedia</span>
              </div>
              <div
                className="grid grid-cols-1 gap-2 sm:grid-cols-2"
                role="radiogroup"
                aria-label="Pilih platform tujuan"
              >
                {DESTINATION_PLATFORMS.map((platformId, index) => {
                  const meta = PLATFORM_META[platformId];
                  const selected = type === platformId;
                  return (
                    <button
                      key={platformId}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setType(platformId)}
                      className={`flex items-start gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors ${
                        index === DESTINATION_PLATFORMS.length - 1 ? 'sm:col-span-2' : ''
                      } ${
                        selected
                          ? 'border-[var(--signal-live-border)] bg-[var(--bg-elevated)] text-[var(--fg-primary)]'
                          : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--fg-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--fg-primary)]'
                      }`}
                    >
                      <span className="mt-0.5 shrink-0">
                        <PlatformIcon platform={platformId} size={16} branded />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[var(--fg-primary)]">
                            {meta.label}
                          </span>
                          <span
                            className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                              selected
                                ? 'border-[var(--signal-live-border)] bg-[var(--signal-live-bg)] text-[var(--signal-live)]'
                                : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--fg-secondary)]'
                            }`}
                          >
                            {meta.modeTag}
                          </span>
                        </span>
                        <span className="mt-0.5 block text-[11px] leading-snug text-[var(--fg-secondary)]">
                          {meta.caption}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 py-2.5">
            <div className="flex items-center gap-2">
              <PlatformIcon platform={type} size={15} branded />
              <span className="text-xs font-semibold text-[var(--fg-primary)]">
                {PLATFORM_META[type].label}
              </span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-[var(--fg-secondary)]">
              {PLATFORM_META[type].helpNote}
            </p>
          </div>

          {(type === 'whatsapp-channel' || type === 'whatsapp-group') && waAccounts.length > 1 && (
            <div>
              <label htmlFor="dest-wa-acc" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                Akun WhatsApp Pengirim
              </label>
              <select
                id="dest-wa-acc"
                value={waAccountId}
                onChange={(e) => setWaAccountId(e.target.value)}
                className="field-input text-xs"
              >
                {waAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.label} ({acc.status})
                  </option>
                ))}
              </select>
            </div>
          )}

          {type === 'whatsapp-channel' && (
            <div className="space-y-2">
              <label htmlFor="dest-wa-jid" className="block text-xs font-medium text-[var(--fg-secondary)]">
                Link Undangan Saluran atau JID <code className="font-mono">@newsletter</code>
              </label>
              <div className="flex gap-2">
                <input
                  id="dest-wa-jid"
                  type="text"
                  required
                  value={channelJid}
                  onChange={(e) => setChannelJid(e.target.value)}
                  placeholder="https://whatsapp.com/channel/..."
                  className="field-input font-mono text-xs"
                />
                <button
                  type="button"
                  disabled={resolving || !channelJid.trim()}
                  onClick={() => void handleResolveChannelLink()}
                  className="btn-secondary shrink-0 !text-xs"
                >
                  <Link2 className="h-3.5 w-3.5" />
                  {resolving ? 'Cek...' : 'Cek Link'}
                </button>
              </div>
            </div>
          )}

          {type === 'whatsapp-group' && (
            <div>
              <label htmlFor="dest-wa-group" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                ID Grup WhatsApp (<code className="font-mono">@g.us</code>)
              </label>
              <input
                id="dest-wa-group"
                type="text"
                required
                value={groupJid}
                onChange={(e) => setGroupJid(e.target.value)}
                placeholder="120363000000000000@g.us"
                className="field-input font-mono text-xs"
              />
              <p className="mt-1.5 text-[11px] text-[var(--fg-secondary)]">
                Tips: klik tombol <strong>Pindai Grup</strong> di halaman Destinations untuk menambahkan grup dalam 1 klik tanpa mengetik JID manual.
              </p>
            </div>
          )}

          <div>
            <label htmlFor="dest-name" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
              Nama Tujuan
            </label>
            <input
              id="dest-name"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: Saluran Info Teknologi"
              className="field-input"
            />
          </div>

          {type === 'telegram' && (
            <>
              <div>
                <label htmlFor="dest-tg-token" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                  Telegram Bot Token
                </label>
                <input
                  id="dest-tg-token"
                  type="password"
                  required
                  value={botToken}
                  onChange={(e) => setBotToken(e.target.value)}
                  placeholder="123456:ABC-DEF..."
                  className="field-input font-mono text-xs"
                />
              </div>
              <div>
                <label htmlFor="dest-tg-chat" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                  Channel / Chat ID
                </label>
                <input
                  id="dest-tg-chat"
                  type="text"
                  required
                  value={chatId}
                  onChange={(e) => setChatId(e.target.value)}
                  placeholder="@namachannel atau -1001234567"
                  className="field-input font-mono text-xs"
                />
              </div>
            </>
          )}

          {type === 'discord' && (
            <div>
              <label htmlFor="dest-dc-url" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                Discord Webhook URL
              </label>
              <input
                id="dest-dc-url"
                type="url"
                required
                value={webhookUrl}
                onChange={(e) => setWebhookUrl(e.target.value)}
                placeholder="https://discord.com/api/webhooks/..."
                className="field-input font-mono text-xs"
              />
            </div>
          )}

          {type === 'webhook-out' && (
            <div className="space-y-3">
              <div>
                <label htmlFor="dest-wh-url" className="mb-1.5 block text-xs font-medium text-[var(--fg-secondary)]">
                  URL Endpoint Tujuan (POST JSON)
                </label>
                <input
                  id="dest-wh-url"
                  type="url"
                  required
                  value={outWebhookUrl}
                  onChange={(e) => setOutWebhookUrl(e.target.value)}
                  placeholder="https://n8n.domainmu.com/webhook/relayhub"
                  className="field-input font-mono text-xs"
                />
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2">
                <div>
                  <label htmlFor="dest-wh-hdr" className="mb-1 block text-[11px] text-[var(--fg-secondary)]">
                    Nama Header Rahasia
                  </label>
                  <input
                    id="dest-wh-hdr"
                    type="text"
                    value={outSecretHeader}
                    onChange={(e) => setOutSecretHeader(e.target.value)}
                    placeholder="X-RelayHub-Secret"
                    className="field-input font-mono text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="dest-wh-val" className="mb-1 block text-[11px] text-[var(--fg-secondary)]">
                    Nilai Token / Secret (Opsional)
                  </label>
                  <input
                    id="dest-wh-val"
                    type="password"
                    value={outSecretValue}
                    onChange={(e) => setOutSecretValue(e.target.value)}
                    placeholder="Rahasia opsional"
                    className="field-input font-mono text-xs"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Per-Destination Watermark Override + Full WatermarkStudio */}
          <div className="space-y-3">
            <div className="space-y-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-[var(--fg-primary)]">
                    Watermark Foto & Video Khusus Tujuan Ini
                  </p>
                  <p className="mt-0.5 text-[11px] text-[var(--fg-secondary)]">
                    Pilih apakah tujuan ini mengikuti watermark global workspace, memakai watermark khusus lewat Studio, atau dimatikan.
                  </p>
                </div>
                {watermarkMode === 'custom' && editingDestId && (
                  <button
                    type="button"
                    disabled={savingWatermarkOnly || submitting}
                    onClick={() => void handleSaveCustomWatermarkOnly()}
                    className="btn-secondary !min-h-7 shrink-0 !px-2.5 !text-[11px]"
                  >
                    <Check className="h-3 w-3" />
                    {savingWatermarkOnly ? 'Menyimpan...' : 'Simpan Watermark'}
                  </button>
                )}
              </div>

              <div className="segmented-track w-full">
                {(
                  [
                    { value: 'inherit', label: 'Ikut Global' },
                    { value: 'custom', label: 'Watermark Khusus' },
                    { value: 'off', label: 'Matikan' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    data-active={watermarkMode === opt.value}
                    onClick={() => handleSelectWatermarkMode(opt.value)}
                    className="segmented-item flex-1 justify-center !min-h-7 !text-xs"
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {watermarkMode === 'custom' && (
              <div className="min-w-0 space-y-2">
                <WatermarkStudio
                  value={customWm}
                  onChange={(next) => {
                    if (!next.enabled) {
                      setWatermarkMode('off');
                      return;
                    }
                    setCustomWm(next);
                  }}
                  onNotify={onNotify}
                />
                <p className="text-[11px] text-[var(--fg-secondary)]">
                  Pengaturan di Watermark Studio akan ikut tersimpan saat kamu menekan{' '}
                  <strong className="font-medium text-[var(--fg-primary)]">
                    {editingDestId ? 'Simpan Perubahan' : `Simpan ${PLATFORM_META[type].shortLabel}`}
                  </strong>
                  .
                </p>
              </div>
            )}
          </div>

          {/* Per-Destination Hashtag Override */}
          <div className="space-y-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3.5">
            <div>
              <p className="text-xs font-semibold text-[var(--fg-primary)]">Hashtag (per destination)</p>
              <p className="mt-0.5 text-[11px] text-[var(--fg-secondary)]">
                Override penanganan hashtag untuk tujuan ini. Pilih Ikuti Route agar memakai pengaturan route.
              </p>
            </div>
            <div className="segmented-track w-full">
              {(
                [
                  { value: 'inherit', label: 'Ikuti Route' },
                  { value: 'keep', label: 'Biarkan' },
                  { value: 'remove', label: 'Hapus #tag' },
                  { value: 'unhash', label: 'Hapus tanda #' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  data-active={hashtagMode === opt.value}
                  onClick={() => setHashtagMode(opt.value)}
                  className="segmented-item flex-1 justify-center !min-h-7 !text-xs"
                >
                  {opt.label}
                </button>
              ))}
            </div>
            {hashtagMode !== 'inherit' && (
              <div>
                <label htmlFor="dest-hashtag-allow" className="mb-1 block text-[11px] text-[var(--fg-secondary)]">
                  Hashtag yang tetap dipertahankan (koma)
                </label>
                <input
                  id="dest-hashtag-allow"
                  type="text"
                  value={hashtagAllowlistText}
                  onChange={(e) => setHashtagAllowlistText(e.target.value)}
                  placeholder="Kuliner, Semarang"
                  className="field-input !bg-[var(--bg-surface)] text-xs"
                />
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-4">
            <div>
              {editingDest && (
                <button
                  type="button"
                  disabled={busyId === editingDest.id || submitting}
                  onClick={() => void handleDelete(editingDest)}
                  className="btn-danger !min-h-8 !px-3 !text-xs"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Hapus Tujuan
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => setDrawerOpen(false)} className="btn-secondary">
                Batal
              </button>
              <button type="submit" disabled={submitting} className="btn-primary">
                {submitting
                  ? 'Menyimpan...'
                  : editingDestId
                    ? 'Simpan Perubahan'
                    : `Simpan ${PLATFORM_META[type].shortLabel}`}
              </button>
            </div>
          </div>
        </form>
      </Drawer>
    </div>
  );
}
