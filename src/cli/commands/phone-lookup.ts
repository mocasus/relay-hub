import * as p from '@clack/prompts';
import type { PhoneLookupResult, PhoneTagCategory } from '../../shared/types.js';
import { getStringFlag, type ParsedArgs } from '../args.js';
import {
  canUseClackDisplay,
  canUseClackPrompts,
  ClackCancelError,
  ensureClackAuth,
  formatClackIntroTitle,
  unwrapPrompt,
  validateRequiredText,
  withClackSpinner,
} from '../clack-ui.js';
import { ansi, formatKeyValue, formatRelativeTime, formatTable } from '../format.js';
import type { RuntimeHandle } from '../runtime.js';
import type { CommandContext } from './index.js';

const CATEGORY_LABELS: Record<PhoneTagCategory, string> = {
  personal: 'Personal',
  business: 'Bisnis',
  courier: 'Kurir',
  vip: 'VIP',
  spam: 'Spam',
  scam: 'Penipu / Scam',
  other: 'Lainnya',
};

function formatRiskBadge(risk: PhoneLookupResult['risk'], color: boolean): string {
  const s = ansi(color);
  if (risk.level === 'safe') return s.live(`● AMAN (${risk.trustScore}/100)`);
  if (risk.level === 'danger') return s.err(`● BAHAYA (${risk.trustScore}/100)`);
  if (risk.level === 'caution') return s.warn(`● WASPADA (${risk.trustScore}/100)`);
  return s.secondary(`○ NETRAL (${risk.trustScore}/100)`);
}

function buildLookupCardText(res: PhoneLookupResult, color: boolean): string {
  const s = ansi(color);
  const waText = !res.whatsapp.checked
    ? s.muted(`○ Tidak dicek (${res.whatsapp.error ?? 'WA belum terhubung'})`)
    : res.whatsapp.registered
      ? res.whatsapp.isBusiness
        ? s.live('● TERDAFTAR (WhatsApp Business)')
        : s.live('● TERDAFTAR')
      : s.warn('○ Tidak terdaftar di WhatsApp');

  const rows: Array<[string, string]> = [
    ...(res.displayName ? [['Nama', s.bold(s.live(res.displayName))] as [string, string]] : []),
    ['Nomor', `${s.bold(s.primary(res.formatted))}  ${s.muted(`(${res.e164})`)}`],
    ['Negara', `${res.country.name}  ${s.muted(res.country.timezone)}`],
    ['Operator', `${res.carrier.name}  ${s.muted(`[${res.carrier.lineType}]`)}`],
    ['WhatsApp', waText],
    ['Kepercayaan', formatRiskBadge(res.risk, color)],
  ];

  if (res.whatsapp.contactName) {
    rows.push(['Kontak WA', s.primary(res.whatsapp.contactName)]);
  }
  if (res.whatsapp.pushName && res.whatsapp.pushName !== res.whatsapp.contactName) {
    rows.push(['PushName WA', s.secondary(res.whatsapp.pushName)]);
  }
  if (res.whatsapp.about) {
    rows.push(['Bio WA', s.secondary(res.whatsapp.about)]);
  }
  if (res.whatsapp.sharedGroups && res.whatsapp.sharedGroups.length > 0) {
    rows.push(['Grup Bersama', s.secondary(res.whatsapp.sharedGroups.slice(0, 4).join(', '))]);
  }
  if (res.whatsapp.businessProfile) {
    const bp = res.whatsapp.businessProfile;
    if (bp.category) rows.push(['Kategori Biz', s.primary(bp.category)]);
    if (bp.description) rows.push(['Deskripsi', s.secondary(bp.description.slice(0, 120))]);
    if (bp.website && bp.website.length > 0) rows.push(['Website', s.live(bp.website[0])]);
    if (bp.address) rows.push(['Alamat', s.secondary(bp.address)]);
  }
  if (res.external && res.external.providersUsed.length > 0) {
    const extParts = [
      res.external.ownerName ? `Nama: ${res.external.ownerName}` : '',
      typeof res.external.fraudScore === 'number' ? `Fraud ${res.external.fraudScore}/100` : '',
      res.external.city || res.external.region
        ? [res.external.city, res.external.region].filter(Boolean).join(', ')
        : '',
      res.external.voip ? 'VoIP' : '',
    ].filter(Boolean);
    if (extParts.length > 0) {
      rows.push([`Intel (${res.external.providersUsed[0]})`, s.secondary(extParts.join(' · '))]);
    }
  }

  if (res.autoTags && res.autoTags.length > 0) {
    const autoPills = res.autoTags
      .slice(0, 8)
      .map((t) => `${s.live(`#${t.label}`)} ${s.muted(`[${t.sourceLabel}]`)}`)
      .join('  ');
    rows.push(['Auto-Tag Live', autoPills]);
  }

  if (res.tagSummary.length > 0) {
    const tagPills = res.tagSummary
      .slice(0, 8)
      .map((t) => {
        const badge = `#${t.label}${t.count > 1 ? ` (${t.count})` : ''}`;
        if (t.category === 'scam') return s.err(badge);
        if (t.category === 'spam') return s.warn(badge);
        if (t.category === 'vip' || t.category === 'business') return s.live(badge);
        return s.primary(badge);
      })
      .join('  ');
    rows.push(['Tag Lokal', tagPills]);
  } else if (!res.autoTags || res.autoTags.length === 0) {
    rows.push(['Tag Kontak', s.muted('Belum ada tag ditemukan')]);
  }

  const lines = [formatKeyValue(rows, { color })];
  if (res.risk.signals.length > 0) {
    lines.push('');
    lines.push(s.muted('Sinyal Analisis:'));
    for (const sig of res.risk.signals.slice(0, 5)) {
      lines.push(`  ${s.muted('·')} ${s.secondary(sig)}`);
    }
  }
  return lines.join('\n');
}

function validatePhonePrompt(raw: string | undefined): string | undefined {
  const digits = (raw ?? '').replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 15) {
    return 'Masukkan nomor telepon valid (8–15 digit, contoh: 0812-3456-7890 atau +62812...).';
  }
  return undefined;
}

export async function runInteractivePhoneLookup(rt: RuntimeHandle, color: boolean): Promise<void> {
  const s = ansi(color);
  await ensureClackAuth(rt);
  let keepLooking = true;

  while (keepLooking) {
    const rawPhone = unwrapPrompt(
      await p.text({
        message: 'Masukkan nomor HP / WhatsApp yang ingin dicek',
        placeholder: '0812-3456-7890 atau +62812...',
        validate: validatePhonePrompt,
      })
    ).trim();

    let result: PhoneLookupResult;
    try {
      result = await withClackSpinner(
        true,
        `Mengecek identitas & operator untuk ${rawPhone}...`,
        (r) => `Selesai: ${s.bold(r.formatted)} · ${r.carrier.brand}`,
        () => rt.client.lookupPhoneNumber(rawPhone)
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/401|autentikasi/i.test(msg)) {
        rt.authRequired = true;
        await ensureClackAuth(rt);
        continue;
      }
      p.log.error(`Gagal memeriksa nomor: ${msg}`);
      const retry = unwrapPrompt(
        await p.confirm({
          message: 'Coba cek nomor lain?',
          initialValue: true,
        })
      );
      if (!retry) break;
      continue;
    }

    p.note(buildLookupCardText(result, color), `Hasil Cek Nomor · ${result.formatted}`);

    const next = unwrapPrompt(
      await p.select<'tag' | 'again' | 'history' | 'done'>({
        message: 'Langkah berikutnya',
        options: [
          { value: 'tag', label: 'Tambah Tag untuk Nomor Ini', hint: 'Simpan nama/label/peringatan spam lokal' },
          { value: 'again', label: 'Cek Nomor Lain', hint: 'Cari nomor telepon berikutnya' },
          { value: 'history', label: 'Lihat Riwayat Cek Terakhir', hint: 'Daftar nomor yang pernah dicek' },
          { value: 'done', label: 'Selesai', hint: 'Tutup Phone Lookup' },
        ],
      })
    );

    if (next === 'done') {
      keepLooking = false;
      break;
    }

    if (next === 'tag') {
      const label = unwrapPrompt(
        await p.text({
          message: `Label tag untuk ${result.formatted}`,
          placeholder: 'Contoh: Kurir JNE / Budi Kantor / Penipu Pinjol',
          validate: (v) => validateRequiredText(v, 'Label tag'),
        })
      ).trim();

      const category = unwrapPrompt(
        await p.select<PhoneTagCategory>({
          message: 'Pilih kategori tag',
          options: (Object.keys(CATEGORY_LABELS) as PhoneTagCategory[]).map((key) => ({
            value: key,
            label: CATEGORY_LABELS[key],
          })),
        })
      );

      const note = unwrapPrompt(
        await p.text({
          message: 'Catatan tambahan (opsional)',
          placeholder: 'Enter untuk lewati',
          defaultValue: '',
        })
      ).trim();

      await withClackSpinner(
        true,
        'Menyimpan tag nomor...',
        () => `Tag "${label}" (${CATEGORY_LABELS[category]}) tersimpan untuk ${result.formatted}.`,
        () => rt.client.addPhoneTag({ phone: result.normalizedPhone, label, category, note: note || undefined })
      );
      continue;
    }

    if (next === 'history') {
      const { history } = await rt.client.listPhoneLookupHistory(12);
      if (history.length === 0) {
        p.log.info('Belum ada riwayat cek nomor.');
      } else {
        const rows = history.map((h) => [
          h.displayPhone,
          h.carrierName,
          h.waRegistered === true ? 'WA OK' : h.waRegistered === false ? 'No WA' : '-',
          `${h.tagCount} tag`,
          formatRelativeTime(h.lastCheckedAt),
        ]);
        p.note(formatTable(['NOMOR', 'OPERATOR', 'WA', 'TAGS', 'TERAKHIR'], rows, { color }), 'Riwayat Cek Nomor');
      }
    }
  }
}

export async function runPhoneLookupCommand(parsed: ParsedArgs, ctx: CommandContext): Promise<number> {
  const sub = parsed.positionals[1];
  const rt = await ctx.openRuntime({ startLoops: false, silentLogs: true });

  try {
    // Subcommand: relayhub lookup history
    if (sub === 'history') {
      const { history } = await rt.client.listPhoneLookupHistory(25);
      if (ctx.json) {
        ctx.printJson({ history });
        return 0;
      }
      if (history.length === 0) {
        ctx.io.stdout('Belum ada riwayat cek nomor.\n');
        return 0;
      }
      const rows = history.map((h) => [
        h.displayPhone,
        h.countryName,
        h.carrierName,
        h.waRegistered === true ? 'TERDAFTAR' : h.waRegistered === false ? 'TIDAK' : '-',
        String(h.tagCount),
        formatRelativeTime(h.lastCheckedAt),
      ]);
      ctx.io.stdout(
        `${formatTable(['NOMOR', 'NEGARA', 'OPERATOR', 'WHATSAPP', 'TAGS', 'TERAKHIR'], rows, { color: ctx.color })}\n`
      );
      return 0;
    }

    // Subcommand: relayhub lookup tag <nomor> --label "..." [--category spam] [--note "..."]
    if (sub === 'tag') {
      const phone = parsed.positionals[2] ?? getStringFlag(parsed.flags, 'phone') ?? '';
      const label = getStringFlag(parsed.flags, 'label') ?? parsed.positionals.slice(3).join(' ').trim();
      const category = (getStringFlag(parsed.flags, 'category') ?? 'other') as PhoneTagCategory;
      const note = getStringFlag(parsed.flags, 'note');
      if (!phone || !label) {
        ctx.io.stderr(
          'Gunakan: relayhub lookup tag <nomor> --label "<nama/tag>" [--category personal|business|courier|vip|spam|scam|other] [--note "..."]\n'
        );
        return 2;
      }
      const res = await rt.client.addPhoneTag({ phone, label, category, note });
      if (ctx.json) {
        ctx.printJson(res);
      } else {
        ctx.io.stdout(`Tag "${res.tag.label}" (${res.tag.category}) disimpan untuk ${res.tag.normalizedPhone}.\n`);
      }
      return 0;
    }

    // Interactive Clack Lookup when no phone arg provided in TTY
    const rawPhone = getStringFlag(parsed.flags, 'phone') ?? (sub ? parsed.positionals.slice(1).join(' ').trim() : '');
    if (!rawPhone) {
      if (canUseClackPrompts(ctx)) {
        p.intro(formatClackIntroTitle(ctx.color, 'Cek Nomor · Phone Identity Lookup'));
        try {
          await runInteractivePhoneLookup(rt, ctx.color);
          p.outro('Cek nomor selesai.');
          return 0;
        } catch (err) {
          if (err instanceof ClackCancelError) return 0;
          throw err;
        }
      }
      ctx.io.stderr(
        'Gunakan: relayhub lookup <nomor> [--account primary] [--json]\n' +
          '         relayhub lookup tag <nomor> --label "Kurir JNE" [--category courier]\n' +
          '         relayhub lookup history\n'
      );
      return 2;
    }

    const accountId = getStringFlag(parsed.flags, 'account');
    const useClack = canUseClackDisplay(ctx);
    if (useClack) {
      p.intro(formatClackIntroTitle(ctx.color, 'Cek Nomor'));
      if (canUseClackPrompts(ctx)) {
        try {
          await ensureClackAuth(rt);
        } catch (err) {
          if (err instanceof ClackCancelError) return 0;
          throw err;
        }
      }
    }

    const res = await withClackSpinner(
      useClack,
      `Memeriksa ${rawPhone}...`,
      (r) => `Hasil siap untuk ${r.formatted}`,
      () => rt.client.lookupPhoneNumber(rawPhone, accountId)
    );

    if (ctx.json) {
      ctx.printJson(res);
      return 0;
    }

    if (useClack) {
      p.note(buildLookupCardText(res, ctx.color), `Identitas Nomor · ${res.formatted}`);
      p.outro(`Tambah tag cepat: relayhub lookup tag ${res.normalizedPhone} --label "Nama" --category personal`);
      return 0;
    }

    ctx.io.stdout(`${buildLookupCardText(res, ctx.color)}\n`);
    return 0;
  } finally {
    await rt.close();
  }
}
