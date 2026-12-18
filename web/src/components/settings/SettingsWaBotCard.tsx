import { memo, useCallback, useEffect, useState } from 'react';
import {
  Bot,
  Crown,
  Download,
  History,
  Plus,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type {
  DestinationRecord,
  WaBotConfig,
  WaBotConfigResponse,
  WaBotLogRecord,
  WhatsAppAccountRecord,
  WhatsAppGroupInfo,
} from '../../../../src/shared/types';
import { api, formatRelativeTime } from '../../api';
import { PrivacyValue } from '../PrivacyValue';

interface SettingsWaBotCardProps {
  waAccounts: WhatsAppAccountRecord[];
  privacyHidden: boolean;
  onNotify: (msg: string, isError?: boolean) => void;
}

export const SettingsWaBotCard = memo(function SettingsWaBotCard({
  waAccounts,
  privacyHidden,
  onNotify,
}: SettingsWaBotCardProps) {
  const [data, setData] = useState<WaBotConfigResponse | null>(null);
  const [draft, setDraft] = useState<WaBotConfig | null>(null);
  const [logs, setLogs] = useState<WaBotLogRecord[]>([]);
  const [destinations, setDestinations] = useState<DestinationRecord[]>([]);
  const [joinedGroups, setJoinedGroups] = useState<WhatsAppGroupInfo[]>([]);
  const [loadingGroups, setLoadingGroups] = useState(false);
  const [saving, setSaving] = useState(false);

  const [newOwner, setNewOwner] = useState('');
  const [newUserPhone, setNewUserPhone] = useState('');
  const [newUserLabel, setNewUserLabel] = useState('');
  const [selectedGroupJid, setSelectedGroupJid] = useState('');

  const loadAll = useCallback(async () => {
    try {
      const [cfgRes, logsRes, destRes] = await Promise.all([
        api.getWaBotConfig(),
        api.listWaBotLogs(25).catch(() => ({ logs: [] as WaBotLogRecord[] })),
        api.listDestinations().catch(() => ({ destinations: [] as DestinationRecord[] })),
      ]);
      setData(cfgRes);
      setDraft(cfgRes.config);
      setLogs(logsRes.logs);
      setDestinations(destRes.destinations);
    } catch {
      // ignore initial error
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleSave(nextConfig?: WaBotConfig) {
    const payload = nextConfig ?? draft;
    if (!payload) return;
    setSaving(true);
    try {
      const res = await api.updateWaBotConfig(payload);
      setData(res);
      setDraft(res.config);
      onNotify('Pengaturan Bot WhatsApp (.menu) tersimpan & aktif.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSaving(false);
    }
  }

  async function handleLoadGroups() {
    setLoadingGroups(true);
    try {
      const res = await api.listWhatsAppGroups(draft?.accountId || 'primary');
      setJoinedGroups(res.groups ?? []);
      if ((res.groups ?? []).length === 0) {
        onNotify('Belum ada grup WhatsApp yang terbaca di akun ini.');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    } finally {
      setLoadingGroups(false);
    }
  }

  async function handleClearLogs() {
    try {
      await api.clearWaBotLogs();
      setLogs([]);
      onNotify('Riwayat perintah bot dibersihkan.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : String(err), true);
    }
  }

  if (!draft) {
    return (
      <div className="surface-panel p-4 text-xs text-[var(--fg-secondary)]">
        Memuat pengaturan Bot WhatsApp...
      </div>
    );
  }

  const waConnected = data?.whatsapp?.status === 'CONNECTED';

  function addOwner() {
    if (!draft) return;
    const digits = newOwner.replace(/\D/g, '');
    const norm = digits.startsWith('08') ? `62${digits.slice(1)}` : digits;
    if (norm.length < 8) {
      onNotify('Masukkan nomor WhatsApp yang valid (minimal 8 digit).', true);
      return;
    }
    if (draft.ownerPhones.includes(norm)) {
      setNewOwner('');
      return;
    }
    setDraft({ ...draft, ownerPhones: [...draft.ownerPhones, norm] });
    setNewOwner('');
  }

  function removeOwner(phone: string) {
    if (!draft) return;
    if (draft.ownerPhones.length <= 1) {
      onNotify('Minimal harus ada 1 Owner Bot.', true);
      return;
    }
    setDraft({ ...draft, ownerPhones: draft.ownerPhones.filter((p) => p !== phone) });
  }

  function addUser() {
    if (!draft) return;
    const digits = newUserPhone.replace(/\D/g, '');
    const norm = digits.startsWith('08') ? `62${digits.slice(1)}` : digits;
    if (norm.length < 8) {
      onNotify('Masukkan nomor User yang valid (minimal 8 digit).', true);
      return;
    }
    if (draft.ownerPhones.includes(norm)) {
      onNotify('Nomor tersebut sudah terdaftar sebagai Owner.', true);
      return;
    }
    const others = draft.allowedUsers.filter((u) => u.phone !== norm);
    setDraft({
      ...draft,
      allowedUsers: [...others, { phone: norm, label: newUserLabel.trim() || undefined }],
    });
    setNewUserPhone('');
    setNewUserLabel('');
  }

  function addAllowedGroup() {
    if (!draft || !selectedGroupJid) return;
    if (draft.allowedGroups.some((g) => g.jid === selectedGroupJid)) return;
    const found = joinedGroups.find((g) => g.id === selectedGroupJid);
    setDraft({
      ...draft,
      allowedGroups: [
        ...draft.allowedGroups,
        {
          jid: selectedGroupJid,
          name: found?.name || selectedGroupJid,
          allowAllMembers: false,
        },
      ],
    });
    setSelectedGroupJid('');
  }

  return (
    <div className="surface-panel overflow-hidden">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]/60 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--signal-live-border)] bg-[var(--signal-live-bg)] text-[var(--signal-live)]">
            <Bot className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-[var(--fg-primary)]">
                WhatsApp Command Bot (<code className="font-mono">{draft.prefix}menu</code>)
              </h3>
              <span
                style={
                  draft.enabled && waConnected
                    ? {
                        color: 'var(--signal-live)',
                        backgroundColor: 'var(--signal-live-bg)',
                        borderColor: 'var(--signal-live-border)',
                      }
                    : undefined
                }
                className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-elevated)] px-2 py-0.5 font-mono text-[10px] text-[var(--fg-secondary)]"
              >
                {draft.enabled ? (waConnected ? 'Online · Baileys' : 'Aktif · Menunggu WA') : 'Nonaktif'}
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-[var(--fg-secondary)]">
              Kendali RelayHub, Auto-Downloader, Stiker WA, dan Cek Nomor langsung dari chat WhatsApp dengan tombol Poll native.
            </p>
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={draft.enabled}
          data-checked={draft.enabled}
          aria-label="Aktifkan Bot WhatsApp"
          onClick={() => setDraft({ ...draft, enabled: !draft.enabled })}
          className="toggle-switch"
        >
          <span className="toggle-switch-knob" />
        </button>
      </div>

      <div className="space-y-5 p-4">
        {/* Capabilities + Core Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[var(--fg-secondary)]">Mesin Lokal:</span>
            <span className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${data?.capabilities.sharp ? 'bg-[var(--signal-live-bg)] text-[var(--signal-live)]' : 'bg-[var(--bg-elevated)] text-[var(--fg-secondary)]'}`}>
              Sharp {data?.capabilities.sharp ? 'OK' : 'Off'}
            </span>
            <span className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${data?.capabilities.ffmpeg ? 'bg-[var(--signal-live-bg)] text-[var(--signal-live)]' : 'bg-[var(--bg-elevated)] text-[var(--fg-secondary)]'}`}>
              FFmpeg {data?.capabilities.ffmpeg ? 'OK' : 'Off'}
            </span>
            <span className={`rounded px-1.5 py-0.5 font-mono text-[10px] ${data?.capabilities.ytDlp ? 'bg-[var(--signal-live-bg)] text-[var(--signal-live)]' : 'bg-[var(--bg-elevated)] text-[var(--fg-secondary)]'}`}>
              yt-dlp {data?.capabilities.ytDlp ? 'OK' : 'Opsional'}
            </span>
          </div>
          <span className="font-mono text-[10px] text-[var(--fg-secondary)]">
            Non-terdaftar: Silent Ignore
          </span>
        </div>

        <div className="grid gap-3 sm:grid-cols-4">
          <div>
            <label htmlFor="bot-prefix" className="mb-1 block text-xs font-medium text-[var(--fg-secondary)]">
              Prefix Perintah
            </label>
            <input
              id="bot-prefix"
              type="text"
              maxLength={2}
              value={draft.prefix}
              onChange={(e) => setDraft({ ...draft, prefix: e.target.value || '.' })}
              className="field-input font-mono text-xs"
            />
          </div>
          <div>
            <label htmlFor="bot-account" className="mb-1 block text-xs font-medium text-[var(--fg-secondary)]">
              Akun Baileys
            </label>
            <select
              id="bot-account"
              value={draft.accountId}
              onChange={(e) => setDraft({ ...draft, accountId: e.target.value })}
              className="field-input text-xs"
            >
              {(waAccounts.length > 0 ? waAccounts : [{ id: 'primary', label: 'WhatsApp Utama' }]).map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.label} ({acc.id})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="bot-pack" className="mb-1 block text-xs font-medium text-[var(--fg-secondary)]">
              Nama Pack Stiker
            </label>
            <input
              id="bot-pack"
              type="text"
              maxLength={48}
              value={draft.stickerPackName}
              onChange={(e) => setDraft({ ...draft, stickerPackName: e.target.value })}
              className="field-input text-xs"
            />
          </div>
          <div>
            <label htmlFor="bot-author" className="mb-1 block text-xs font-medium text-[var(--fg-secondary)]">
              Author Stiker
            </label>
            <input
              id="bot-author"
              type="text"
              maxLength={48}
              value={draft.stickerAuthor}
              onChange={(e) => setDraft({ ...draft, stickerAuthor: e.target.value })}
              className="field-input text-xs"
            />
          </div>
        </div>

        {/* Behavior Switches */}
        <div className="grid gap-2 sm:grid-cols-2">
          {(
            [
              {
                key: 'autoDownloadLinks' as const,
                icon: Download,
                label: 'Auto-Download Link Sosial',
                desc: 'Kirim link TikTok / X / IG / YT langsung di chat tanpa mengetik .dl',
              },
              {
                key: 'interactiveButtons' as const,
                icon: Sparkles,
                label: 'Tombol Interaktif WhatsApp (Button & List)',
                desc: 'Tampilkan tombol cepat & daftar menu interaktif di .menu, .status, .mode, dan .preview',
              },
              {
                key: 'sendReactions' as const,
                icon: Bot,
                label: 'Reaksi Emoji Status',
                desc: 'Beri reaksi ⏳ → ✅ / ❌ otomatis pada pesan perintah',
              },
              {
                key: 'allowSelfAccount' as const,
                icon: ShieldCheck,
                label: 'Izinkan Pesan Tersimpan Akun Ini',
                desc: 'Akun WA yang tertaut bisa akses sebagai Owner di chat diri sendiri',
              },
            ] as const
          ).map((item) => (
            <div
              key={item.key}
              className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2.5"
            >
              <div className="min-w-0">
                <p className="text-xs font-medium text-[var(--fg-primary)]">{item.label}</p>
                <p className="mt-0.5 text-[11px] text-[var(--fg-secondary)]">{item.desc}</p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={draft[item.key]}
                data-checked={draft[item.key]}
                aria-label={item.label}
                onClick={() => setDraft({ ...draft, [item.key]: !draft[item.key] })}
                className="toggle-switch"
              >
                <span className="toggle-switch-knob" />
              </button>
            </div>
          ))}
        </div>

        {/* Owner Phones */}
        <div className="space-y-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3">
          <div className="flex items-center gap-2">
            <Crown className="h-3.5 w-3.5 text-[var(--signal-warn)]" />
            <h4 className="text-xs font-semibold text-[var(--fg-primary)]">
              Owner Bot (Akses Penuh · {draft.ownerPhones.length})
            </h4>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {draft.ownerPhones.map((phone) => (
              <span
                key={phone}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--signal-warn-border)] bg-[var(--signal-warn-bg)] px-2.5 py-1 font-mono text-[11px] text-[var(--fg-primary)]"
              >
                <PrivacyValue value={`+${phone}`} hidden={privacyHidden} interactive={false} label="owner bot" />
                {draft.ownerPhones.length > 1 && (
                  <button
                    type="button"
                    onClick={() => removeOwner(phone)}
                    aria-label={`Hapus owner ${phone}`}
                    className="rounded-full p-0.5 text-[var(--fg-secondary)] hover:text-[var(--signal-err)]"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </span>
            ))}
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={newOwner}
              onChange={(e) => setNewOwner(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addOwner();
                }
              }}
              placeholder="Tambah nomor Owner (mis. 08123456789)"
              className="field-input flex-1 font-mono text-xs"
            />
            <button type="button" onClick={addOwner} className="btn-secondary !min-h-8 shrink-0 !px-3 !text-xs">
              <Plus className="h-3.5 w-3.5" />
              Owner
            </button>
          </div>
        </div>

        {/* Allowed Users (Role: User) */}
        <div className="space-y-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="h-3.5 w-3.5 text-[var(--signal-live)]" />
              <h4 className="text-xs font-semibold text-[var(--fg-primary)]">
                User Terdaftar ({draft.allowedUsers.length})
              </h4>
            </div>
            <span className="text-[10.5px] text-[var(--fg-secondary)]">
              Hanya akses aman: .menu, .dl, .mp3, .s, .brat, .toimg, .cek
            </span>
          </div>

          {draft.allowedUsers.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {draft.allowedUsers.map((u) => (
                <span
                  key={u.phone}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] text-[var(--fg-primary)]"
                >
                  <span className="font-mono">
                    <PrivacyValue value={`+${u.phone}`} hidden={privacyHidden} interactive={false} label="user bot" />
                  </span>
                  {u.label && <span className="text-[var(--fg-secondary)]">· {u.label}</span>}
                  <button
                    type="button"
                    onClick={() =>
                      setDraft({
                        ...draft,
                        allowedUsers: draft.allowedUsers.filter((x) => x.phone !== u.phone),
                      })
                    }
                    aria-label={`Hapus user ${u.phone}`}
                    className="rounded-full p-0.5 text-[var(--fg-secondary)] hover:text-[var(--signal-err)]"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}

          <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
            <input
              type="text"
              value={newUserPhone}
              onChange={(e) => setNewUserPhone(e.target.value)}
              placeholder="Nomor User (mis. 0857...)"
              className="field-input font-mono text-xs"
            />
            <input
              type="text"
              value={newUserLabel}
              onChange={(e) => setNewUserLabel(e.target.value)}
              placeholder="Nama/label opsional"
              className="field-input text-xs"
            />
            <button type="button" onClick={addUser} className="btn-secondary !min-h-8 shrink-0 !px-3 !text-xs">
              <Plus className="h-3.5 w-3.5" />
              User
            </button>
          </div>
        </div>

        {/* Allowed Groups */}
        <div className="space-y-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-semibold text-[var(--fg-primary)]">
                Allowlist Grup WhatsApp ({draft.allowedGroups.length})
              </h4>
              <p className="text-[11px] text-[var(--fg-secondary)]">
                Bot hanya aktif di grup yang terdaftar di sini (atau ketik <code className="font-mono">{draft.prefix}group allow</code> langsung di grup).
              </p>
            </div>
            <button
              type="button"
              disabled={loadingGroups || !waConnected}
              onClick={() => void handleLoadGroups()}
              className="btn-secondary !min-h-7 !px-2.5 !text-[11px]"
            >
              <RefreshCw className={`h-3 w-3 ${loadingGroups ? 'animate-spin' : ''}`} />
              {loadingGroups ? 'Memuat...' : 'Muat Grup WA'}
            </button>
          </div>

          {draft.allowedGroups.length > 0 && (
            <div className="divide-y divide-[var(--border-hairline)] rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
              {draft.allowedGroups.map((g) => (
                <div key={g.jid} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-[var(--fg-primary)]">{g.name}</p>
                    <p className="truncate font-mono text-[10px] text-[var(--fg-secondary)]">{g.jid}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-[var(--fg-secondary)]">
                      <input
                        type="checkbox"
                        checked={g.allowAllMembers}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            allowedGroups: draft.allowedGroups.map((item) =>
                              item.jid === g.jid ? { ...item, allowAllMembers: e.target.checked } : item
                            ),
                          })
                        }
                        className="accent-[var(--signal-live)]"
                      />
                      Semua member (User)
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setDraft({
                          ...draft,
                          allowedGroups: draft.allowedGroups.filter((item) => item.jid !== g.jid),
                        })
                      }
                      aria-label={`Hapus grup ${g.name}`}
                      className="rounded p-1 text-[var(--fg-secondary)] hover:text-[var(--signal-err)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {joinedGroups.length > 0 && (
            <div className="flex gap-2">
              <select
                value={selectedGroupJid}
                onChange={(e) => setSelectedGroupJid(e.target.value)}
                className="field-input flex-1 text-xs"
              >
                <option value="">Pilih grup WhatsApp untuk diizinkan...</option>
                {joinedGroups
                  .filter((g) => !draft.allowedGroups.some((ag) => ag.jid === g.id))
                  .map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name} ({g.participantsCount ?? 0} anggota)
                    </option>
                  ))}
              </select>
              <button
                type="button"
                disabled={!selectedGroupJid}
                onClick={addAllowedGroup}
                className="btn-secondary !min-h-8 shrink-0 !px-3 !text-xs"
              >
                <Plus className="h-3.5 w-3.5" />
                Izinkan
              </button>
            </div>
          )}
        </div>

        {/* .post Target Destinations + Module Toggles */}
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3">
            <h4 className="text-xs font-semibold text-[var(--fg-primary)]">Modul Aktif</h4>
            <div className="space-y-1.5 text-xs">
              {(
                [
                  { key: 'downloader' as const, label: 'Downloader & MP3 (.dl, .mp3, Auto-Link)' },
                  { key: 'stickers' as const, label: 'Stiker & Media (.s, .brat, .toimg, .wm)' },
                  { key: 'phoneLookup' as const, label: 'Cek Nomor & Tag (.cek, .tag)' },
                  { key: 'relayControl' as const, label: 'Kendali RelayHub (.status, .draft, .post)' },
                  { key: 'groupTools' as const, label: 'Grup Tools (.hidetag, .group)' },
                ] as const
              ).map((m) => (
                <label key={m.key} className="flex cursor-pointer items-center gap-2 text-[var(--fg-primary)]">
                  <input
                    type="checkbox"
                    checked={draft.modules[m.key]}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        modules: { ...draft.modules, [m.key]: e.target.checked },
                      })
                    }
                    className="accent-[var(--signal-live)]"
                  />
                  <span>{m.label}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="space-y-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-3">
            <h4 className="text-xs font-semibold text-[var(--fg-primary)]">
              Tujuan Broadcast <code className="font-mono">{draft.prefix}post</code>
            </h4>
            <p className="text-[11px] text-[var(--fg-secondary)]">
              Kosongkan untuk otomatis memakai semua saluran WhatsApp yang aktif.
            </p>
            <div className="max-h-32 space-y-1 overflow-y-auto text-xs">
              {destinations.filter((d) => d.enabled).map((d) => {
                const checked = draft.postDestinationIds.includes(d.id);
                return (
                  <label key={d.id} className="flex cursor-pointer items-center gap-2 text-[var(--fg-primary)]">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          postDestinationIds: e.target.checked
                            ? [...draft.postDestinationIds, d.id]
                            : draft.postDestinationIds.filter((id) => id !== d.id),
                        })
                      }
                      className="accent-[var(--signal-live)]"
                    />
                    <span className="truncate">{d.name}</span>
                    <span className="ml-auto font-mono text-[10px] text-[var(--fg-secondary)]">{d.type}</span>
                  </label>
                );
              })}
              {destinations.filter((d) => d.enabled).length === 0 && (
                <p className="text-[11px] text-[var(--fg-secondary)]">Belum ada saluran tujuan aktif.</p>
              )}
            </div>
          </div>
        </div>

        {/* Save Bar */}
        <div className="flex items-center justify-between gap-3 border-t border-[var(--border-hairline)] pt-3">
          <span className="text-[11px] text-[var(--fg-secondary)]">
            Coba ketik <code className="font-mono text-[var(--fg-primary)]">{draft.prefix}menu</code> di WhatsApp setelah disimpan.
          </span>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="btn-primary !min-h-8 !px-3.5 !text-xs"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? 'Menyimpan...' : 'Simpan Config Bot'}
          </button>
        </div>

        {/* Recent Bot Command Logs */}
        <div className="space-y-2 border-t border-[var(--border-hairline)] pt-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--fg-primary)]">
              <History className="h-3.5 w-3.5 text-[var(--fg-secondary)]" />
              Riwayat Perintah Bot ({logs.length})
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void loadAll()}
                className="btn-ghost !min-h-7 !px-2 !text-[11px]"
              >
                <RefreshCw className="h-3 w-3" />
                Segarkan
              </button>
              {logs.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleClearLogs()}
                  className="btn-ghost !min-h-7 !px-2 !text-[11px] text-[var(--signal-err)]"
                >
                  <Trash2 className="h-3 w-3" />
                  Hapus
                </button>
              )}
            </div>
          </div>

          {logs.length === 0 ? (
            <p className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2.5 text-[11px] text-[var(--fg-secondary)]">
              Belum ada perintah WhatsApp yang dijalankan.
            </p>
          ) : (
            <div className="max-h-48 divide-y divide-[var(--border-hairline)] overflow-y-auto rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[11px]">
              {logs.slice(0, 20).map((log) => (
                <div key={log.id} className="flex items-center justify-between gap-2 px-3 py-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          log.status === 'ok' ? 'bg-[var(--signal-live)]' : 'bg-[var(--signal-err)]'
                        }`}
                      />
                      <code className="truncate font-mono text-[var(--fg-primary)]">{log.command}</code>
                      <span className="rounded bg-[var(--bg-elevated)] px-1 py-0.5 font-mono text-[9.5px] text-[var(--fg-secondary)]">
                        {log.senderRole}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-[10px] text-[var(--fg-secondary)]">
                      {log.chatName} · +{log.senderPhone}
                      {log.error ? ` · Error: ${log.error}` : ''}
                    </p>
                  </div>
                  <div className="shrink-0 text-right font-mono text-[10px] text-[var(--fg-secondary)]">
                    <div>{log.durationMs}ms</div>
                    <div>{formatRelativeTime(log.createdAt)}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
});
