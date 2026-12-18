import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Check,
  Clock,
  Copy,
  ExternalLink,
  Globe,
  History,
  KeyRound,
  Loader2,
  MessageCircle,
  Phone,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShieldQuestion,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Tag,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  PhoneLookupHistoryRecord,
  PhoneLookupProviderConfigPublic,
  PhoneLookupResult,
  PhoneTagCategory,
  PhoneTagRecord,
  WhatsAppAccountRecord,
} from '../../../src/shared/types';
import { api, formatRelativeTime } from '../api';
import { AnimatedNumber } from './AnimatedNumber';

interface PhoneLookupTabProps {
  waAccounts: WhatsAppAccountRecord[];
  onNotify: (msg: string, isError?: boolean) => void;
}

const TAG_CATEGORIES: Array<{
  value: PhoneTagCategory;
  label: string;
  badgeClass: string;
}> = [
  {
    value: 'personal',
    label: 'Personal',
    badgeClass: 'border-sky-500/30 bg-sky-500/10 text-sky-300',
  },
  {
    value: 'business',
    label: 'Bisnis',
    badgeClass: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
  },
  {
    value: 'courier',
    label: 'Kurir',
    badgeClass: 'border-indigo-500/30 bg-indigo-500/10 text-indigo-300',
  },
  {
    value: 'vip',
    label: 'VIP',
    badgeClass: 'border-teal-500/30 bg-teal-500/10 text-teal-300',
  },
  {
    value: 'spam',
    label: 'Spam',
    badgeClass: 'border-amber-500/35 bg-amber-500/12 text-amber-300',
  },
  {
    value: 'scam',
    label: 'Penipu / Scam',
    badgeClass: 'border-red-500/35 bg-red-500/12 text-red-300',
  },
  {
    value: 'other',
    label: 'Lainnya',
    badgeClass: 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--fg-secondary)]',
  },
];

function categoryStyle(cat: PhoneTagCategory): string {
  return (
    TAG_CATEGORIES.find((c) => c.value === cat)?.badgeClass ??
    'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--fg-secondary)]'
  );
}

function categoryLabel(cat: PhoneTagCategory): string {
  return TAG_CATEGORIES.find((c) => c.value === cat)?.label ?? cat;
}

export function PhoneLookupTab({ waAccounts, onNotify }: PhoneLookupTabProps) {
  const [query, setQuery] = useState('');
  const [accountId, setAccountId] = useState<string>(() => {
    const connected = waAccounts.find((a) => a.status === 'CONNECTED');
    return connected?.id ?? waAccounts[0]?.id ?? 'primary';
  });
  const [searching, setSearching] = useState(false);
  const [result, setResult] = useState<PhoneLookupResult | null>(null);
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [copied, setCopied] = useState(false);

  // Provider API settings drawer
  const [showProviders, setShowProviders] = useState(false);
  const [providerCfg, setProviderCfg] = useState<PhoneLookupProviderConfigPublic | null>(null);
  const [ipqsInput, setIpqsInput] = useState('');
  const [abstractInput, setAbstractInput] = useState('');
  const [customUrlInput, setCustomUrlInput] = useState('');
  const [customHeaderNameInput, setCustomHeaderNameInput] = useState('');
  const [customHeaderValInput, setCustomHeaderValInput] = useState('');
  const [savingProviders, setSavingProviders] = useState(false);

  // Tag form
  const [tagLabel, setTagLabel] = useState('');
  const [tagCategory, setTagCategory] = useState<PhoneTagCategory>('personal');
  const [tagNote, setTagNote] = useState('');
  const [savingTag, setSavingTag] = useState(false);

  // Sidebar directory (history + saved tag search)
  const [sideTab, setSideTab] = useState<'history' | 'directory'>('history');
  const [history, setHistory] = useState<PhoneLookupHistoryRecord[]>([]);
  const [directoryTags, setDirectoryTags] = useState<PhoneTagRecord[]>([]);
  const [dirSearch, setDirSearch] = useState('');
  const [loadingSide, setLoadingSide] = useState(false);

  const loadSideData = useCallback(async (tagQuery = '') => {
    setLoadingSide(true);
    try {
      const [hRes, tRes, cRes] = await Promise.all([
        api.listPhoneLookupHistory(25),
        api.listPhoneTags({ q: tagQuery }),
        api.getPhoneLookupConfig().catch(() => null),
      ]);
      setHistory(hRes.history);
      setDirectoryTags(tRes.tags);
      if (cRes?.config) {
        setProviderCfg(cRes.config);
        setCustomUrlInput(cRes.config.customLookupUrl || '');
        setCustomHeaderNameInput(cRes.config.customLookupHeaderName || '');
      }
    } catch {
      // ignore initial load errors
    } finally {
      setLoadingSide(false);
    }
  }, []);

  useEffect(() => {
    void loadSideData('');
  }, [loadSideData]);

  const runLookup = useCallback(
    async (rawPhone: string) => {
      const trimmed = rawPhone.trim();
      if (!trimmed) {
        onNotify('Masukkan nomor telepon yang ingin dicek.', true);
        return;
      }
      setSearching(true);
      try {
        const res = await api.lookupPhoneNumber(trimmed, accountId || undefined);
        setAvatarFailed(false);
        setResult(res);
        setQuery(trimmed);
        void loadSideData(dirSearch);
      } catch (err) {
        onNotify(err instanceof Error ? err.message : 'Gagal memeriksa nomor.', true);
      } finally {
        setSearching(false);
      }
    },
    [accountId, dirSearch, loadSideData, onNotify]
  );

  const handleSubmitLookup = (e: React.FormEvent) => {
    e.preventDefault();
    void runLookup(query);
  };

  const handleSaveProviders = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProviders(true);
    try {
      const patch: Record<string, string> = {
        customLookupUrl: customUrlInput.trim(),
        customLookupHeaderName: customHeaderNameInput.trim(),
      };
      if (ipqsInput.trim()) patch.ipqsApiKey = ipqsInput.trim();
      if (abstractInput.trim()) patch.abstractApiKey = abstractInput.trim();
      if (customHeaderValInput.trim()) patch.customLookupHeaderValue = customHeaderValInput.trim();
      const res = await api.updatePhoneLookupConfig(patch);
      setProviderCfg(res.config);
      setIpqsInput('');
      setAbstractInput('');
      setCustomHeaderValInput('');
      onNotify('Pengaturan provider lookup real-time disimpan.');
      setShowProviders(false);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan provider.', true);
    } finally {
      setSavingProviders(false);
    }
  };

  const handleClearProviderKey = async (field: 'ipqsApiKey' | 'abstractApiKey' | 'customLookupHeaderValue') => {
    try {
      const res = await api.updatePhoneLookupConfig({ [field]: '' });
      setProviderCfg(res.config);
      onNotify('Kunci provider dihapus.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal menghapus kunci.', true);
    }
  };

  const handleAddTag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!result) return;
    if (!tagLabel.trim()) {
      onNotify('Label tag tidak boleh kosong.', true);
      return;
    }
    setSavingTag(true);
    try {
      await api.addPhoneTag({
        phone: result.normalizedPhone,
        label: tagLabel.trim(),
        category: tagCategory,
        note: tagNote.trim() || undefined,
      });
      setTagLabel('');
      setTagNote('');
      onNotify('Tag nomor berhasil disimpan.');
      const updated = await api.lookupPhoneNumber(result.normalizedPhone, accountId || undefined);
      setResult(updated);
      void loadSideData(dirSearch);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal menyimpan tag.', true);
    } finally {
      setSavingTag(false);
    }
  };

  const handleDeleteTag = async (tagId: string) => {
    try {
      await api.deletePhoneTag(tagId);
      onNotify('Tag dihapus.');
      if (result) {
        const updated = await api.lookupPhoneNumber(result.normalizedPhone, accountId || undefined);
        setResult(updated);
      }
      void loadSideData(dirSearch);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal menghapus tag.', true);
    }
  };

  const handleCopyPhone = () => {
    if (!result) return;
    void navigator.clipboard?.writeText(result.e164);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  const activeProviderCount =
    (providerCfg?.hasIpqsKey ? 1 : 0) +
    (providerCfg?.hasAbstractKey ? 1 : 0) +
    (providerCfg?.customLookupUrl ? 1 : 0);

  const riskMeta = result
    ? result.risk.level === 'safe'
      ? {
          label: 'Aman',
          icon: ShieldCheck,
          color: 'text-[var(--signal-live)]',
          border: 'border-emerald-500/30 bg-emerald-500/10',
        }
      : result.risk.level === 'danger'
        ? {
            label: 'Bahaya',
            icon: ShieldAlert,
            color: 'text-[var(--signal-err)]',
            border: 'border-red-500/35 bg-red-500/10',
          }
        : result.risk.level === 'caution'
          ? {
              label: 'Waspada',
              icon: AlertTriangle,
              color: 'text-[var(--signal-warn)]',
              border: 'border-amber-500/35 bg-amber-500/10',
            }
          : {
              label: 'Netral',
              icon: ShieldQuestion,
              color: 'text-[var(--fg-secondary)]',
              border: 'border-[var(--border-subtle)] bg-[var(--bg-elevated)]',
            }
    : null;

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      {/* Header & Search Bar */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-emerald-500/25 bg-emerald-500/10 text-[var(--signal-live)]">
                <Phone className="h-3.5 w-3.5" />
              </span>
              <h1 className="text-lg font-semibold tracking-tight text-[var(--fg-primary)]">
                Cek Nomor &amp; Identitas Real-Time
              </h1>
            </div>
            <p className="mt-1 text-xs text-[var(--fg-secondary)]">
              Identitas WhatsApp (Kontak/PushName, PP, Bio &amp; Business), deteksi operator, reputasi API eksternal, OSINT publik &amp; buku tag lokal.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {providerCfg && (
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-[11px] text-[var(--fg-secondary)]">
                <UserCheck className="h-3.5 w-3.5 text-[var(--signal-live)]" />
                {providerCfg.waCachedContacts} kontak WA ter-cache
              </span>
            )}
            <button
              type="button"
              onClick={() => setShowProviders((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                showProviders || activeProviderCount > 0
                  ? 'border-emerald-500/35 bg-emerald-500/10 text-[var(--signal-live)]'
                  : 'border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              API Opsional{activeProviderCount > 0 ? ` (${activeProviderCount})` : ''}
            </button>
            {waAccounts.length > 0 && (
              <select
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs text-[var(--fg-primary)] outline-none focus:border-[var(--signal-live)]"
              >
                {waAccounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.label} ({acc.status === 'CONNECTED' ? 'Online' : acc.status ?? 'Offline'})
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {/* Collapsible Provider API Settings Panel */}
        {showProviders && (
          <form
            onSubmit={handleSaveProviders}
            className="mt-4 space-y-3 rounded-xl border border-emerald-500/20 bg-[var(--bg-canvas)] p-4"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--fg-primary)]">
                <KeyRound className="h-3.5 w-3.5 text-[var(--signal-live)]" />
                Provider Lookup Real-Time (Opsional — API Resmi)
              </div>
              <button
                type="button"
                onClick={() => setShowProviders(false)}
                className="rounded p-1 text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <p className="text-[11px] text-[var(--fg-secondary)]">
              Pasang API key gratis/berbayar dari provider resmi untuk menarik nama pemilik, skor spam/fraud, deteksi VoIP, dan tag eksternal otomatis setiap kali cek nomor.
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <div className="mb-1 flex items-center justify-between text-[11px]">
                  <span className="font-medium text-[var(--fg-primary)]">IPQualityScore API Key</span>
                  {providerCfg?.hasIpqsKey ? (
                    <span className="flex items-center gap-1.5 text-[var(--signal-live)]">
                      Aktif ({providerCfg.ipqsKeyPreview})
                      <button
                        type="button"
                        onClick={() => void handleClearProviderKey('ipqsApiKey')}
                        className="text-[var(--signal-err)] hover:underline"
                      >
                        hapus
                      </button>
                    </span>
                  ) : (
                    <span className="text-[var(--fg-secondary)]">Gratis 1.000/bln (CNAM + Spam)</span>
                  )}
                </div>
                <input
                  type="password"
                  value={ipqsInput}
                  onChange={(e) => setIpqsInput(e.target.value)}
                  placeholder={providerCfg?.hasIpqsKey ? 'Kosongkan untuk pertahankan key lama' : 'Tempel IPQS API Key...'}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs text-[var(--fg-primary)] outline-none focus:border-[var(--signal-live)]"
                />
              </div>
              <div>
                <div className="mb-1 flex items-center justify-between text-[11px]">
                  <span className="font-medium text-[var(--fg-primary)]">AbstractAPI Phone Key</span>
                  {providerCfg?.hasAbstractKey ? (
                    <span className="flex items-center gap-1.5 text-[var(--signal-live)]">
                      Aktif ({providerCfg.abstractKeyPreview})
                      <button
                        type="button"
                        onClick={() => void handleClearProviderKey('abstractApiKey')}
                        className="text-[var(--signal-err)] hover:underline"
                      >
                        hapus
                      </button>
                    </span>
                  ) : (
                    <span className="text-[var(--fg-secondary)]">Validasi HLR &amp; Carrier</span>
                  )}
                </div>
                <input
                  type="password"
                  value={abstractInput}
                  onChange={(e) => setAbstractInput(e.target.value)}
                  placeholder={providerCfg?.hasAbstractKey ? 'Kosongkan untuk pertahankan key lama' : 'Tempel AbstractAPI Key...'}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs text-[var(--fg-primary)] outline-none focus:border-[var(--signal-live)]"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[11px] font-medium text-[var(--fg-primary)]">
                  Custom Lookup JSON Endpoint (opsional — gunakan <code className="text-[var(--signal-live)]">{'{{phone}}'}</code> atau <code className="text-[var(--signal-live)]">{'{{e164}}'}</code>)
                </label>
                <input
                  type="text"
                  value={customUrlInput}
                  onChange={(e) => setCustomUrlInput(e.target.value)}
                  placeholder="https://api.providerkamu.com/lookup?phone={{phone}}"
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 font-mono text-xs text-[var(--fg-primary)] outline-none focus:border-[var(--signal-live)]"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] text-[var(--fg-secondary)]">
                  Custom Header Name (opsional)
                </label>
                <input
                  type="text"
                  value={customHeaderNameInput}
                  onChange={(e) => setCustomHeaderNameInput(e.target.value)}
                  placeholder="Authorization / X-API-Key"
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs text-[var(--fg-primary)] outline-none focus:border-[var(--signal-live)]"
                />
              </div>
              <div>
                <div className="mb-1 flex items-center justify-between text-[11px] text-[var(--fg-secondary)]">
                  <span>Custom Header Value (opsional)</span>
                  {providerCfg?.hasCustomHeaderValue && (
                    <button
                      type="button"
                      onClick={() => void handleClearProviderKey('customLookupHeaderValue')}
                      className="text-[var(--signal-err)] hover:underline"
                    >
                      hapus secret
                    </button>
                  )}
                </div>
                <input
                  type="password"
                  value={customHeaderValInput}
                  onChange={(e) => setCustomHeaderValInput(e.target.value)}
                  placeholder={providerCfg?.hasCustomHeaderValue ? 'Tersimpan · kosongkan jika tetap' : 'Bearer ...'}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs text-[var(--fg-primary)] outline-none focus:border-[var(--signal-live)]"
                />
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingProviders}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--signal-live)] px-3.5 py-1.5 text-xs font-semibold text-zinc-950 hover:opacity-90 disabled:opacity-60"
              >
                {savingProviders && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Simpan Pengaturan API
              </button>
            </div>
          </form>
        )}

        <form onSubmit={handleSubmitLookup} className="mt-4 flex flex-col gap-2.5 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--fg-secondary)]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Masukkan nomor HP / WA (mis. 0812-3456-7890 atau +62812...)"
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] py-2.5 pr-4 pl-10 font-mono text-sm text-[var(--fg-primary)] placeholder:font-sans placeholder:text-[var(--fg-secondary)]/70 outline-none transition-colors focus:border-[var(--signal-live)]"
            />
          </div>
          <button
            type="submit"
            disabled={searching}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--signal-live)] px-5 py-2.5 text-sm font-semibold text-zinc-950 transition-opacity hover:opacity-90 disabled:opacity-60"
          >
            {searching ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Memeriksa...
              </>
            ) : (
              <>
                <Search className="h-4 w-4" />
                Cek Nomor
              </>
            )}
          </button>
        </form>
      </section>

      {/* Main Split Grid */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Result Panel */}
        <div className="space-y-4 lg:col-span-8">
          {!result ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-surface)]/50 px-6 py-16 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--fg-secondary)]">
                <Smartphone className="h-5 w-5" />
              </div>
              <h2 className="mt-4 text-sm font-semibold text-[var(--fg-primary)]">
                Siap Memeriksa Nomor Telepon
              </h2>
              <p className="mt-1 max-w-md text-xs leading-relaxed text-[var(--fg-secondary)]">
                Langsung jalan tanpa setting API key: otomatis cek WhatsApp (Kontak/PushName, PP, Bio &amp; Business), direktori resmi Indonesia, operator, dan link OSINT publik.
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                {[
                  { label: 'Halo BCA WA', num: '08111500998' },
                  { label: 'PLN 123 WA', num: '08122123123' },
                  { label: 'BPJS WA', num: '08118165165' },
                  { label: 'Telkomsel WA', num: '08111111111' },
                ].map((sample) => (
                  <button
                    key={sample.num}
                    type="button"
                    onClick={() => void runLookup(sample.num)}
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1 text-[11px] text-[var(--fg-secondary)] transition-colors hover:border-[var(--signal-live)]/50 hover:text-[var(--fg-primary)]"
                  >
                    Coba: {sample.label}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <>
              {/* Identity Hero Card */}
              <div
                key={result.e164}
                className="animate-card-reveal rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="flex items-center gap-4">
                    {result.whatsapp.profilePicUrl && !avatarFailed ? (
                      <img
                        src={result.whatsapp.profilePicUrl}
                        alt={result.formatted}
                        referrerPolicy="no-referrer"
                        onError={() => setAvatarFailed(true)}
                        className="h-14 w-14 rounded-2xl border border-[var(--border-subtle)] object-cover"
                      />
                    ) : (
                      <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] font-mono text-base font-semibold text-[var(--fg-primary)]">
                        {result.country.code}
                      </div>
                    )}
                    <div>
                      {result.displayName && (
                        <div className="mb-0.5 text-base font-semibold text-[var(--fg-primary)]">
                          {result.displayName}
                        </div>
                      )}
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-base font-semibold tracking-tight text-[var(--fg-primary)]">
                          {result.formatted}
                        </span>
                        <button
                          type="button"
                          onClick={handleCopyPhone}
                          className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2 py-1 text-[11px] text-[var(--fg-secondary)] transition-colors hover:text-[var(--fg-primary)]"
                        >
                          {copied ? <Check className="h-3 w-3 text-[var(--signal-live)]" /> : <Copy className="h-3 w-3" />}
                          {copied ? 'Disalin' : 'Salin'}
                        </button>
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
                        {result.whatsapp.checked ? (
                          result.whatsapp.registered ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-[var(--signal-live)]">
                              <MessageCircle className="h-3 w-3" />
                              WhatsApp Aktif
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-medium text-[var(--signal-warn)]">
                              Tidak Terdaftar WA
                            </span>
                          )
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 py-0.5 text-[11px] text-[var(--fg-secondary)]">
                            WA Offline · Cek Lokal
                          </span>
                        )}
                        {result.whatsapp.isBusiness && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-sky-500/30 bg-sky-500/10 px-2.5 py-0.5 text-[11px] font-medium text-sky-300">
                            <Building2 className="h-3 w-3" />
                            WA Business
                          </span>
                        )}
                        {result.whatsapp.pushName && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-violet-500/30 bg-violet-500/10 px-2.5 py-0.5 text-[11px] text-violet-300">
                            PushName: {result.whatsapp.pushName}
                          </span>
                        )}
                        <span className="font-mono text-[11px] text-[var(--fg-secondary)]">
                          {result.e164}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Trust Gauge */}
                  {riskMeta && (
                    <div className={`min-w-[168px] rounded-xl border px-3.5 py-2.5 ${riskMeta.border}`}>
                      <div className="flex items-center gap-2.5">
                        <riskMeta.icon className={`h-5 w-5 shrink-0 ${riskMeta.color}`} />
                        <div className="min-w-0 flex-1">
                          <div className={`text-xs font-semibold ${riskMeta.color}`}>
                            {riskMeta.label} · <AnimatedNumber value={result.risk.trustScore} suffix="/100" />
                          </div>
                          <div className="text-[10px] text-[var(--fg-secondary)]">Skor Kepercayaan</div>
                        </div>
                      </div>
                      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                        <div
                          className="animate-bar-grow h-full rounded-full"
                          style={{
                            width: `${Math.max(4, Math.min(100, result.risk.trustScore))}%`,
                            backgroundColor:
                              result.risk.level === 'safe'
                                ? 'var(--signal-live)'
                                : result.risk.level === 'danger'
                                  ? 'var(--signal-err)'
                                  : result.risk.level === 'caution'
                                    ? 'var(--signal-warn)'
                                    : 'var(--fg-secondary)',
                          }}
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Metadata Grid */}
                <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
                    <div className="flex items-center gap-1.5 text-[11px] text-[var(--fg-secondary)]">
                      <Smartphone className="h-3.5 w-3.5" />
                      Operator / Jenis
                    </div>
                    <div className="mt-1 text-xs font-semibold text-[var(--fg-primary)]">
                      {result.carrier.name}
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-[var(--fg-secondary)]">
                      Prefix {result.carrier.prefix} · {result.carrier.lineType}
                    </div>
                  </div>

                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
                    <div className="flex items-center gap-1.5 text-[11px] text-[var(--fg-secondary)]">
                      <Globe className="h-3.5 w-3.5" />
                      Negara &amp; Zona Waktu
                    </div>
                    <div className="mt-1 text-xs font-semibold text-[var(--fg-primary)]">
                      {result.country.name} (+{result.country.dialCode})
                    </div>
                    <div className="mt-0.5 text-[11px] text-[var(--fg-secondary)]">
                      {result.external?.city || result.external?.region
                        ? [result.external.city, result.external.region].filter(Boolean).join(', ')
                        : result.country.timezone}
                    </div>
                  </div>

                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
                    <div className="flex items-center gap-1.5 text-[11px] text-[var(--fg-secondary)]">
                      <MessageCircle className="h-3.5 w-3.5" />
                      Bio / About WhatsApp
                    </div>
                    <div className="mt-1 line-clamp-2 text-xs text-[var(--fg-primary)]">
                      {result.whatsapp.about || (
                        <span className="text-[var(--fg-secondary)]">Tidak tersedia / disembunyikan</span>
                      )}
                    </div>
                  </div>
                </div>

                {/* External API Reputation Card */}
                {result.external && result.external.providersUsed.length > 0 && (
                  <div className="mt-4 rounded-xl border border-violet-500/25 bg-violet-500/8 p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-violet-300">
                        <Sparkles className="h-3.5 w-3.5" />
                        Intelijen API Real-Time ({result.external.providersUsed.join(' + ')})
                      </div>
                      {typeof result.external.fraudScore === 'number' && (
                        <span
                          className={`rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold ${
                            result.external.fraudScore >= 75
                              ? 'border-red-500/35 bg-red-500/15 text-red-300'
                              : result.external.fraudScore >= 45
                                ? 'border-amber-500/35 bg-amber-500/15 text-amber-300'
                                : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                          }`}
                        >
                          Fraud Score: {result.external.fraudScore}/100
                        </span>
                      )}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-3 text-xs text-[var(--fg-primary)]">
                      {result.external.ownerName && <span>Pemilik: <strong>{result.external.ownerName}</strong></span>}
                      {result.external.carrier && <span>Carrier API: {result.external.carrier}</span>}
                      {result.external.voip && <span className="text-[var(--signal-warn)]">VoIP / Virtual</span>}
                      {result.external.spammer && <span className="text-[var(--signal-err)]">Dilaporkan Spammer</span>}
                      {result.external.active === true && <span className="text-[var(--signal-live)]">Saluran Aktif</span>}
                    </div>
                  </div>
                )}

                {/* Business Profile Block */}
                {result.whatsapp.businessProfile && (
                  <div className="mt-4 rounded-xl border border-sky-500/20 bg-sky-500/5 p-3.5">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-sky-300">
                      <Building2 className="h-3.5 w-3.5" />
                      Profil WhatsApp Business
                      {result.whatsapp.businessProfile.category && (
                        <span className="ml-1 rounded-md border border-sky-500/30 px-1.5 py-0.5 text-[10px]">
                          {result.whatsapp.businessProfile.category}
                        </span>
                      )}
                    </div>
                    {result.whatsapp.businessProfile.description && (
                      <p className="mt-1.5 text-xs leading-relaxed text-[var(--fg-primary)]">
                        {result.whatsapp.businessProfile.description}
                      </p>
                    )}
                    <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-[var(--fg-secondary)]">
                      {result.whatsapp.businessProfile.email && (
                        <span>Email: {result.whatsapp.businessProfile.email}</span>
                      )}
                      {result.whatsapp.businessProfile.address && (
                        <span>Alamat: {result.whatsapp.businessProfile.address}</span>
                      )}
                      {result.whatsapp.businessProfile.website?.map((site) => (
                        <a
                          key={site}
                          href={site.startsWith('http') ? site : `https://${site}`}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[var(--signal-live)] hover:underline"
                        >
                          {site}
                        </a>
                      ))}
                    </div>
                  </div>
                )}

                {/* Quick OSINT Public Links */}
                {result.osintLinks && result.osintLinks.length > 0 && (
                  <div className="mt-4 border-t border-[var(--border-subtle)] pt-3.5">
                    <div className="text-[11px] font-medium text-[var(--fg-secondary)]">
                      Verifikasi Cepat OSINT &amp; Laporan Publik
                    </div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {result.osintLinks.map((link) => (
                        <a
                          key={link.id}
                          href={link.url}
                          target="_blank"
                          rel="noreferrer"
                          title={link.desc}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--fg-primary)] transition-colors hover:border-[var(--signal-live)]/50 hover:text-[var(--signal-live)]"
                        >
                          {link.label}
                          <ExternalLink className="h-3 w-3 opacity-70" />
                        </a>
                      ))}
                    </div>
                  </div>
                )}

                {/* Signals */}
                {result.risk.signals.length > 0 && (
                  <div className="mt-4 border-t border-[var(--border-subtle)] pt-3">
                    <div className="text-[11px] font-medium text-[var(--fg-secondary)]">
                      Sinyal Analisis
                    </div>
                    <ul className="mt-1.5 space-y-1">
                      {result.risk.signals.map((sig, idx) => (
                        <li key={idx} className="flex items-start gap-2 text-xs text-[var(--fg-secondary)]">
                          <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-[var(--fg-secondary)]" />
                          <span>{sig}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {/* Real-Time Auto-Tags + Local Tag Book */}
              <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Tag className="h-4 w-4 text-[var(--signal-live)]" />
                    <h2 className="text-sm font-semibold text-[var(--fg-primary)]">
                      Tag Otomatis &amp; Buku Tag ({(result.autoTags?.length ?? 0) + result.tags.length})
                    </h2>
                  </div>
                  <span className="text-[11px] text-[var(--fg-secondary)]">
                    Gabungan WA Live, API Eksternal &amp; Tag Lokal
                  </span>
                </div>

                {/* Real-time Auto-Tags */}
                {result.autoTags && result.autoTags.length > 0 && (
                  <div className="mt-3">
                    <div className="mb-1.5 flex items-center gap-1 text-[10px] font-semibold tracking-wider text-emerald-400 uppercase">
                      <Sparkles className="h-3 w-3" />
                      Terdeteksi Otomatis (Real-Time)
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {result.autoTags.map((at, idx) => (
                        <span
                          key={`${at.label}-${idx}`}
                          className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs ${categoryStyle(at.category)}`}
                        >
                          <span className="font-semibold">#{at.label}</span>
                          <span className="rounded bg-black/25 px-1.5 py-0.5 text-[10px] opacity-90">
                            {at.sourceLabel}
                          </span>
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* Local Manual Tags */}
                {result.tags.length > 0 ? (
                  <div className="mt-3">
                    <div className="mb-1.5 text-[10px] font-semibold tracking-wider text-[var(--fg-secondary)] uppercase">
                      Tag Lokal Tersimpan
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {result.tags.map((tag) => (
                        <div
                          key={tag.id}
                          className={`group inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs ${categoryStyle(tag.category)}`}
                        >
                          <span className="font-medium">#{tag.label}</span>
                          <span className="text-[10px] opacity-75">· {categoryLabel(tag.category)}</span>
                          {tag.note && (
                            <span className="max-w-[160px] truncate text-[10px] opacity-75" title={tag.note}>
                              ({tag.note})
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleDeleteTag(tag.id)}
                            aria-label={`Hapus tag ${tag.label}`}
                            className="ml-0.5 rounded p-0.5 opacity-60 transition-opacity hover:opacity-100"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  (!result.autoTags || result.autoTags.length === 0) && (
                    <p className="mt-3 text-xs leading-relaxed text-[var(--fg-secondary)]">
                      Nomor pribadi yang tidak ada di kontak/grup WA kamu dan bukan WA Business menyembunyikan nama di WhatsApp. Gunakan tombol <strong className="text-[var(--fg-primary)]">OSINT</strong> di atas untuk cek laporan publik, pasang <strong className="text-[var(--fg-primary)]">API Opsional</strong>, atau simpan tag lokal di bawah.
                    </p>
                  )
                )}

                <form
                  onSubmit={handleAddTag}
                  className="mt-4 grid grid-cols-1 gap-2.5 border-t border-[var(--border-subtle)] pt-4 sm:grid-cols-12"
                >
                  <input
                    type="text"
                    value={tagLabel}
                    onChange={(e) => setTagLabel(e.target.value)}
                    placeholder="Tambah tag manual (mis. Kurir JNE, Penipu Pinjol)"
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--fg-primary)] outline-none focus:border-[var(--signal-live)] sm:col-span-5"
                  />
                  <select
                    value={tagCategory}
                    onChange={(e) => setTagCategory(e.target.value as PhoneTagCategory)}
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--fg-primary)] outline-none focus:border-[var(--signal-live)] sm:col-span-3"
                  >
                    {TAG_CATEGORIES.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={tagNote}
                    onChange={(e) => setTagNote(e.target.value)}
                    placeholder="Catatan (opsional)"
                    className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--fg-primary)] outline-none focus:border-[var(--signal-live)] sm:col-span-4"
                  />
                  <div className="sm:col-span-12">
                    <button
                      type="submit"
                      disabled={savingTag || !tagLabel.trim()}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/12 px-3.5 py-1.5 text-xs font-medium text-[var(--signal-live)] transition-colors hover:bg-emerald-500/20 disabled:opacity-50"
                    >
                      {savingTag ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                      Simpan Tag
                    </button>
                  </div>
                </form>
              </div>
            </>
          )}
        </div>

        {/* Right Column: History & Directory */}
        <aside className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 lg:col-span-4">
          <div className="flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-1">
            <button
              type="button"
              onClick={() => setSideTab('history')}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-medium transition-colors ${
                sideTab === 'history'
                  ? 'bg-[var(--bg-elevated)] text-[var(--fg-primary)]'
                  : 'text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
              }`}
            >
              <History className="h-3.5 w-3.5" />
              Riwayat ({history.length})
            </button>
            <button
              type="button"
              onClick={() => setSideTab('directory')}
              className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-medium transition-colors ${
                sideTab === 'directory'
                  ? 'bg-[var(--bg-elevated)] text-[var(--fg-primary)]'
                  : 'text-[var(--fg-secondary)] hover:text-[var(--fg-primary)]'
              }`}
            >
              <Tag className="h-3.5 w-3.5" />
              Buku Tag ({directoryTags.length})
            </button>
          </div>

          {sideTab === 'directory' && (
            <div className="relative mt-3">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--fg-secondary)]" />
              <input
                type="text"
                value={dirSearch}
                onChange={(e) => {
                  setDirSearch(e.target.value);
                  void loadSideData(e.target.value);
                }}
                placeholder="Cari tag atau nomor..."
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] py-1.5 pr-3 pl-8 text-xs text-[var(--fg-primary)] outline-none focus:border-[var(--signal-live)]"
              />
            </div>
          )}

          <div className="mt-3 max-h-[540px] space-y-2 overflow-y-auto pr-0.5">
            {loadingSide && history.length === 0 && directoryTags.length === 0 ? (
              <div className="py-10 text-center text-xs text-[var(--fg-secondary)]">Memuat...</div>
            ) : sideTab === 'history' ? (
              history.length === 0 ? (
                <div className="py-10 text-center text-xs text-[var(--fg-secondary)]">
                  Belum ada riwayat pencarian.
                </div>
              ) : (
                history.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => void runLookup(item.normalizedPhone)}
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-left transition-colors hover:border-[var(--signal-live)]/40 hover:bg-[var(--bg-elevated)]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-[var(--fg-primary)]">
                        {item.displayPhone}
                      </span>
                      <span className="flex items-center gap-1 text-[10px] text-[var(--fg-secondary)]">
                        <Clock className="h-2.5 w-2.5" />
                        {formatRelativeTime(item.lastCheckedAt)}
                      </span>
                    </div>
                    {item.waBusinessName && (
                      <div className="mt-0.5 truncate text-[11px] font-medium text-[var(--signal-live)]">
                        {item.waBusinessName}
                      </div>
                    )}
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[var(--fg-secondary)]">
                      <span>{item.carrierName}</span>
                      <span>·</span>
                      <span
                        className={
                          item.waRegistered === true
                            ? 'text-[var(--signal-live)]'
                            : item.waRegistered === false
                              ? 'text-[var(--signal-warn)]'
                              : ''
                        }
                      >
                        {item.waRegistered === true
                          ? 'WA Aktif'
                          : item.waRegistered === false
                            ? 'Non-WA'
                            : 'WA -'}
                      </span>
                      {item.tagCount > 0 && (
                        <>
                          <span>·</span>
                          <span className="text-[var(--fg-primary)]">{item.tagCount} tag</span>
                        </>
                      )}
                    </div>
                  </button>
                ))
              )
            ) : directoryTags.length === 0 ? (
              <div className="py-10 text-center text-xs text-[var(--fg-secondary)]">
                Belum ada tag tersimpan.
              </div>
            ) : (
              directoryTags.map((tag) => (
                <button
                  key={tag.id}
                  type="button"
                  onClick={() => void runLookup(tag.normalizedPhone)}
                  className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-left transition-colors hover:border-[var(--signal-live)]/40 hover:bg-[var(--bg-elevated)]"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--fg-primary)]">#{tag.label}</span>
                    <span className={`rounded-md border px-1.5 py-0.5 text-[10px] ${categoryStyle(tag.category)}`}>
                      {categoryLabel(tag.category)}
                    </span>
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-[var(--fg-secondary)]">
                    +{tag.normalizedPhone}
                  </div>
                  {tag.note && (
                    <div className="mt-0.5 truncate text-[11px] text-[var(--fg-secondary)]">{tag.note}</div>
                  )}
                </button>
              ))
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
