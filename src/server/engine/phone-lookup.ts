import type {
  ExternalLookupIntel,
  PhoneAutoTag,
  PhoneLookupProviderConfig,
  PhoneLookupResult,
  PhoneOsintLink,
  PhoneRiskAssessment,
  PhoneTagCategory,
  PhoneTagRecord,
  WhatsAppNumberLookup,
} from '../../shared/types.js';

interface CountryMeta {
  code: string;
  dialCode: string;
  name: string;
  timezone: string;
}

const COUNTRY_CODES: CountryMeta[] = [
  { code: 'ID', dialCode: '62', name: 'Indonesia', timezone: 'WIB/WITA/WIT (UTC+7..+9)' },
  { code: 'SG', dialCode: '65', name: 'Singapura', timezone: 'Asia/Singapore (UTC+8)' },
  { code: 'MY', dialCode: '60', name: 'Malaysia', timezone: 'Asia/Kuala_Lumpur (UTC+8)' },
  { code: 'TH', dialCode: '66', name: 'Thailand', timezone: 'Asia/Bangkok (UTC+7)' },
  { code: 'PH', dialCode: '63', name: 'Filipina', timezone: 'Asia/Manila (UTC+8)' },
  { code: 'VN', dialCode: '84', name: 'Vietnam', timezone: 'Asia/Ho_Chi_Minh (UTC+7)' },
  { code: 'AU', dialCode: '61', name: 'Australia', timezone: 'Australia/Sydney (UTC+10)' },
  { code: 'JP', dialCode: '81', name: 'Jepang', timezone: 'Asia/Tokyo (UTC+9)' },
  { code: 'KR', dialCode: '82', name: 'Korea Selatan', timezone: 'Asia/Seoul (UTC+9)' },
  { code: 'CN', dialCode: '86', name: 'Tiongkok', timezone: 'Asia/Shanghai (UTC+8)' },
  { code: 'HK', dialCode: '852', name: 'Hong Kong', timezone: 'Asia/Hong_Kong (UTC+8)' },
  { code: 'TW', dialCode: '886', name: 'Taiwan', timezone: 'Asia/Taipei (UTC+8)' },
  { code: 'IN', dialCode: '91', name: 'India', timezone: 'Asia/Kolkata (UTC+5:30)' },
  { code: 'GB', dialCode: '44', name: 'Inggris', timezone: 'Europe/London (UTC+0)' },
  { code: 'DE', dialCode: '49', name: 'Jerman', timezone: 'Europe/Berlin (UTC+1)' },
  { code: 'FR', dialCode: '33', name: 'Prancis', timezone: 'Europe/Paris (UTC+1)' },
  { code: 'NL', dialCode: '31', name: 'Belanda', timezone: 'Europe/Amsterdam (UTC+1)' },
  { code: 'AE', dialCode: '971', name: 'Uni Emirat Arab', timezone: 'Asia/Dubai (UTC+4)' },
  { code: 'SA', dialCode: '966', name: 'Arab Saudi', timezone: 'Asia/Riyadh (UTC+3)' },
  { code: 'BR', dialCode: '55', name: 'Brasil', timezone: 'America/Sao_Paulo (UTC-3)' },
  { code: 'RU', dialCode: '7', name: 'Rusia', timezone: 'Europe/Moscow (UTC+3)' },
  { code: 'US', dialCode: '1', name: 'Amerika Serikat / Kanada', timezone: 'America/New_York (UTC-5..8)' },
];

const SORTED_COUNTRIES = [...COUNTRY_CODES].sort((a, b) => b.dialCode.length - a.dialCode.length);

const ID_MOBILE_PREFIXES: Record<string, { brand: string; name: string }> = {
  '0811': { brand: 'Telkomsel', name: 'Telkomsel (Kartu Halo)' },
  '0812': { brand: 'Telkomsel', name: 'Telkomsel (SimPATI / Halo)' },
  '0813': { brand: 'Telkomsel', name: 'Telkomsel (SimPATI)' },
  '0821': { brand: 'Telkomsel', name: 'Telkomsel (SimPATI)' },
  '0822': { brand: 'Telkomsel', name: 'Telkomsel (Loop / SimPATI)' },
  '0823': { brand: 'Telkomsel', name: 'Telkomsel (Kartu AS)' },
  '0851': { brand: 'Telkomsel', name: 'Telkomsel / by.U' },
  '0852': { brand: 'Telkomsel', name: 'Telkomsel (Kartu AS)' },
  '0853': { brand: 'Telkomsel', name: 'Telkomsel (Kartu AS)' },
  '0814': { brand: 'Indosat', name: 'Indosat Ooredoo (M2 Broadband)' },
  '0815': { brand: 'Indosat', name: 'Indosat Ooredoo (Mentari / Matrix)' },
  '0816': { brand: 'Indosat', name: 'Indosat Ooredoo (Mentari / Matrix)' },
  '0855': { brand: 'Indosat', name: 'Indosat Ooredoo (Matrix)' },
  '0856': { brand: 'Indosat', name: 'Indosat Ooredoo (IM3)' },
  '0857': { brand: 'Indosat', name: 'Indosat Ooredoo (IM3)' },
  '0858': { brand: 'Indosat', name: 'Indosat Ooredoo (Mentari)' },
  '0817': { brand: 'XL Axiata', name: 'XL Axiata' },
  '0818': { brand: 'XL Axiata', name: 'XL Axiata' },
  '0819': { brand: 'XL Axiata', name: 'XL Axiata' },
  '0859': { brand: 'XL Axiata', name: 'XL Axiata' },
  '0877': { brand: 'XL Axiata', name: 'XL Axiata' },
  '0878': { brand: 'XL Axiata', name: 'XL Axiata' },
  '0831': { brand: 'Axis', name: 'Axis (XL Axiata)' },
  '0832': { brand: 'Axis', name: 'Axis (XL Axiata)' },
  '0833': { brand: 'Axis', name: 'Axis (XL Axiata)' },
  '0838': { brand: 'Axis', name: 'Axis (XL Axiata)' },
  '0895': { brand: 'Tri (3)', name: 'Tri (3 Indonesia / IOH)' },
  '0896': { brand: 'Tri (3)', name: 'Tri (3 Indonesia / IOH)' },
  '0897': { brand: 'Tri (3)', name: 'Tri (3 Indonesia / IOH)' },
  '0898': { brand: 'Tri (3)', name: 'Tri (3 Indonesia / IOH)' },
  '0899': { brand: 'Tri (3)', name: 'Tri (3 Indonesia / IOH)' },
  '0881': { brand: 'Smartfren', name: 'Smartfren Telecom' },
  '0882': { brand: 'Smartfren', name: 'Smartfren Telecom' },
  '0883': { brand: 'Smartfren', name: 'Smartfren Telecom' },
  '0884': { brand: 'Smartfren', name: 'Smartfren Telecom' },
  '0885': { brand: 'Smartfren', name: 'Smartfren Telecom' },
  '0886': { brand: 'Smartfren', name: 'Smartfren Telecom' },
  '0887': { brand: 'Smartfren', name: 'Smartfren Telecom' },
  '0888': { brand: 'Smartfren', name: 'Smartfren Telecom' },
  '0889': { brand: 'Smartfren', name: 'Smartfren Telecom' },
};

const ID_AREA_CODES: Record<string, string> = {
  '021': 'Jakarta / Jabodetabek',
  '022': 'Bandung',
  '024': 'Semarang',
  '0251': 'Bogor',
  '0271': 'Surakarta (Solo)',
  '0274': 'Yogyakarta',
  '031': 'Surabaya / Sidoarjo / Gresik',
  '0341': 'Malang',
  '0361': 'Denpasar / Bali',
  '0411': 'Makassar',
  '0431': 'Manado',
  '0511': 'Banjarmasin',
  '0541': 'Samarinda',
  '0542': 'Balikpapan',
  '061': 'Medan',
  '0711': 'Palembang',
  '0721': 'Bandar Lampung',
  '0751': 'Padang',
  '0761': 'Pekanbaru',
  '0778': 'Batam',
};

const ID_KNOWN_PUBLIC_NUMBERS: Record<
  string,
  { name: string; category: PhoneTagCategory; orgType: string }
> = {
  // Perbankan Indonesia (WA Official & Call Center)
  '628111500998': { name: 'Halo BCA Official (Bank BCA)', category: 'business', orgType: 'Perbankan Resmi' },
  '621500888': { name: 'Halo BCA Call Center', category: 'business', orgType: 'Perbankan Resmi' },
  '628121214017': { name: 'Sabrina BRI Official (Bank BRI)', category: 'business', orgType: 'Perbankan Resmi' },
  '621500017': { name: 'Contact BRI Call Center', category: 'business', orgType: 'Perbankan Resmi' },
  '628118414000': { name: 'MITA Bank Mandiri Official', category: 'business', orgType: 'Perbankan Resmi' },
  '6214000': { name: 'Mandiri Call 14000', category: 'business', orgType: 'Perbankan Resmi' },
  '628118611946': { name: 'BNI Call Official (Bank BNI)', category: 'business', orgType: 'Perbankan Resmi' },
  '621500046': { name: 'BNI Call 1500046', category: 'business', orgType: 'Perbankan Resmi' },
  '6281584114040': { name: 'BSI Official (Bank Syariah Indonesia)', category: 'business', orgType: 'Perbankan Resmi' },
  '6214040': { name: 'BSI Call 14040', category: 'business', orgType: 'Perbankan Resmi' },
  '6214041': { name: 'CIMB Niaga 14041', category: 'business', orgType: 'Perbankan Resmi' },
  '621500365': { name: 'Jenius Help 1500365', category: 'business', orgType: 'Perbankan Resmi' },
  '621500746': { name: 'Tanya Jago 1500746', category: 'business', orgType: 'Perbankan Resmi' },
  '621500130': { name: 'SeaBank Indonesia CS', category: 'business', orgType: 'Perbankan Resmi' },
  // Layanan Publik & BUMN
  '628122123123': { name: 'PLN 123 Official', category: 'business', orgType: 'Layanan Publik' },
  '628118165165': { name: 'CHIKA / PANDAWA BPJS Kesehatan', category: 'business', orgType: 'Layanan Publik' },
  '6281112111121': { name: 'KAI 121 Official (Kereta Api Indonesia)', category: 'business', orgType: 'Transportasi Resmi' },
  '628111111111': { name: 'Veronika Telkomsel Official', category: 'business', orgType: 'Operator Telekomunikasi' },
  '628551000185': { name: 'Indosat Ooredoo IM3 Official', category: 'business', orgType: 'Operator Telekomunikasi' },
  '628170000817': { name: 'Maya XL Axiata Official', category: 'business', orgType: 'Operator Telekomunikasi' },
  '628881212888': { name: 'Smartfren Care Official', category: 'business', orgType: 'Operator Telekomunikasi' },
  '628999800123': { name: 'Triva Tri (3 Indonesia) Official', category: 'business', orgType: 'Operator Telekomunikasi' },
  // Kurir & Logistik
  '622129278888': { name: 'JNE Express Customer Care', category: 'courier', orgType: 'Logistik / Kurir' },
  '622180661888': { name: 'J&T Express Customer Care', category: 'courier', orgType: 'Logistik / Kurir' },
  '622150200050': { name: 'SiCepat Ekspres CS', category: 'courier', orgType: 'Logistik / Kurir' },
  '628118950050': { name: 'SiCepat Ekspres Official WA', category: 'courier', orgType: 'Logistik / Kurir' },
  '622150663333': { name: 'AnterAja Customer Service', category: 'courier', orgType: 'Logistik / Kurir' },
  '621500161': { name: 'Halo Pos Indonesia 1500161', category: 'courier', orgType: 'Logistik / Kurir' },
  // E-Commerce & Digital
  '621500702': { name: 'Shopee Indonesia CS', category: 'business', orgType: 'E-Commerce' },
  '622150849000': { name: 'Gojek Indonesia Support', category: 'business', orgType: 'Layanan Digital' },
  '622180648777': { name: 'Grab Indonesia Support', category: 'business', orgType: 'Layanan Digital' },
  '628041500308': { name: 'Traveloka Customer Service', category: 'business', orgType: 'Travel & Tiket' },
};

export function lookupBuiltInDirectory(
  normalizedPhone: string
): { name: string; category: PhoneTagCategory; orgType: string } | null {
  return ID_KNOWN_PUBLIC_NUMBERS[normalizedPhone] ?? null;
}

export interface NormalizedPhoneInfo {
  valid: boolean;
  normalizedPhone: string;
  e164: string;
  formatted: string;
  nationalNumber: string;
  country: CountryMeta;
  carrier: PhoneLookupResult['carrier'];
}

function formatGroupedDigits(dialCode: string, subscriber: string): string {
  if (dialCode === '62' && subscriber.startsWith('8')) {
    const p1 = subscriber.slice(0, 3);
    const p2 = subscriber.slice(3, 7);
    const p3 = subscriber.slice(7);
    return `+62 ${[p1, p2, p3].filter(Boolean).join('-')}`;
  }
  const chunks = subscriber.match(/.{1,4}/g) ?? [subscriber];
  return `+${dialCode} ${chunks.join('-')}`;
}

export function normalizePhoneInput(rawInput: string): NormalizedPhoneInfo {
  const trimmed = rawInput.trim();
  const hasPlus = trimmed.startsWith('+');
  const digitsOnly = trimmed.replace(/\D/g, '');

  let normalized = digitsOnly;
  const isShortIdHotline =
    !hasPlus && /^(140\d{2}|1500\d{3}|150\d{3})$/.test(digitsOnly);
  if (isShortIdHotline) {
    normalized = `62${digitsOnly}`;
  } else if (!hasPlus && digitsOnly.startsWith('00') && digitsOnly.length > 8) {
    normalized = digitsOnly.slice(2);
  } else if (!hasPlus && digitsOnly.startsWith('0')) {
    normalized = `62${digitsOnly.slice(1)}`;
  } else if (!hasPlus && digitsOnly.startsWith('8') && digitsOnly.length >= 9 && digitsOnly.length <= 13) {
    normalized = `62${digitsOnly}`;
  }

  const valid = isShortIdHotline || (normalized.length >= 8 && normalized.length <= 15);

  let country: CountryMeta = {
    code: 'INTL',
    dialCode: normalized.slice(0, 2) || '0',
    name: 'Internasional',
    timezone: 'UTC',
  };
  for (const c of SORTED_COUNTRIES) {
    if (normalized.startsWith(c.dialCode)) {
      country = c;
      break;
    }
  }

  const subscriber = normalized.slice(country.dialCode.length);
  const nationalNumber = country.code === 'ID' ? `0${subscriber}` : subscriber;
  const e164 = `+${normalized}`;
  const formatted = valid ? formatGroupedDigits(country.dialCode, subscriber) : trimmed;

  let carrier: PhoneLookupResult['carrier'] = {
    brand: 'Tidak diketahui',
    name: country.code === 'ID' ? 'Operator Indonesia (tidak terdaftar)' : `Operator ${country.name}`,
    lineType: 'unknown',
    prefix: nationalNumber.slice(0, 4),
  };

  if (country.code === 'ID') {
    if (
      nationalNumber.startsWith('0800') ||
      nationalNumber.startsWith('0804') ||
      subscriber.startsWith('1500') ||
      subscriber.startsWith('140')
    ) {
      carrier = {
        brand: 'Call Center / Hotline',
        name: 'Call Center / Layanan Resmi Indonesia',
        lineType: 'toll_free',
        prefix: subscriber.startsWith('1500') || subscriber.startsWith('140')
          ? subscriber.slice(0, 4)
          : nationalNumber.slice(0, 4),
      };
    } else if (nationalNumber.startsWith('08')) {
      const p4 = nationalNumber.slice(0, 4);
      const hit = ID_MOBILE_PREFIXES[p4];
      if (hit) {
        carrier = {
          brand: hit.brand,
          name: hit.name,
          lineType: 'mobile',
          prefix: p4,
        };
      } else {
        carrier = {
          brand: 'Seluler ID',
          name: `Seluler Indonesia (prefix ${p4})`,
          lineType: 'mobile',
          prefix: p4,
        };
      }
    } else {
      const p4 = nationalNumber.slice(0, 4);
      const p3 = nationalNumber.slice(0, 3);
      const region = ID_AREA_CODES[p4] ?? ID_AREA_CODES[p3];
      if (region) {
        carrier = {
          brand: 'Telkom / PSTN',
          name: `Telepon Tetap (${region})`,
          lineType: 'landline',
          prefix: ID_AREA_CODES[p4] ? p4 : p3,
          region,
        };
      }
    }
  }

  return {
    valid,
    normalizedPhone: normalized,
    e164,
    formatted,
    nationalNumber,
    country,
    carrier,
  };
}

export function summarizePhoneTags(
  tags: PhoneTagRecord[]
): Array<{ label: string; category: PhoneTagCategory; count: number }> {
  const bucket = new Map<string, { label: string; category: PhoneTagCategory; count: number }>();
  for (const tag of tags) {
    const key = `${tag.label.trim().toLowerCase()}::${tag.category}`;
    const existing = bucket.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      bucket.set(key, { label: tag.label.trim(), category: tag.category, count: 1 });
    }
  }
  return Array.from(bucket.values()).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

export async function fetchExternalLookupIntel(
  normalizedPhone: string,
  e164: string,
  config?: Partial<PhoneLookupProviderConfig>
): Promise<ExternalLookupIntel | null> {
  const ipqsKey = (config?.ipqsApiKey || process.env.IPQS_API_KEY || '').trim();
  const abstractKey = (config?.abstractApiKey || process.env.ABSTRACT_PHONE_API_KEY || '').trim();
  const customUrl = (config?.customLookupUrl || '').trim();

  if (!ipqsKey && !abstractKey && !customUrl) return null;

  const intel: ExternalLookupIntel = {
    providersUsed: [],
    externalTags: [],
  };

  const jobs: Array<Promise<void>> = [];

  if (ipqsKey) {
    jobs.push(
      (async () => {
        const res = await fetch(
          `https://www.ipqualityscore.com/api/json/phone/${encodeURIComponent(ipqsKey)}/${encodeURIComponent(normalizedPhone)}`,
          { signal: AbortSignal.timeout(5_000) }
        );
        if (!res.ok) return;
        const data = (await res.json()) as {
          success?: boolean;
          name?: string;
          fraud_score?: number;
          spammer?: boolean;
          recent_abuse?: boolean;
          VOIP?: boolean;
          active?: boolean;
          carrier?: string;
          city?: string;
          region?: string;
        };
        if (!data.success) return;
        intel.providersUsed.push('IPQualityScore');
        if (data.name && data.name !== 'N/A') intel.ownerName = data.name.trim();
        if (typeof data.fraud_score === 'number') intel.fraudScore = data.fraud_score;
        if (data.spammer) intel.spammer = true;
        if (data.recent_abuse) intel.recentAbuse = true;
        if (data.VOIP) intel.voip = true;
        if (typeof data.active === 'boolean') intel.active = data.active;
        if (data.carrier && data.carrier !== 'N/A') intel.carrier = data.carrier.trim();
        if (data.city && data.city !== 'N/A') intel.city = data.city.trim();
        if (data.region && data.region !== 'N/A') intel.region = data.region.trim();
      })()
    );
  }

  if (abstractKey) {
    jobs.push(
      (async () => {
        const res = await fetch(
          `https://phonevalidation.abstractapi.com/v1/?api_key=${encodeURIComponent(abstractKey)}&phone=${encodeURIComponent(e164)}`,
          { signal: AbortSignal.timeout(5_000) }
        );
        if (!res.ok) return;
        const data = (await res.json()) as {
          valid?: boolean;
          carrier?: string;
          location?: string;
          type?: string;
        };
        if (data.valid === undefined) return;
        intel.providersUsed.push('AbstractAPI');
        if (data.carrier && !intel.carrier) intel.carrier = data.carrier.trim();
        if (data.location && !intel.region) intel.region = data.location.trim();
        if (data.type && /voip/i.test(data.type)) intel.voip = true;
      })()
    );
  }

  if (customUrl) {
    jobs.push(
      (async () => {
        let targetUrl = customUrl
          .replace(/\{\{phone\}\}/g, encodeURIComponent(normalizedPhone))
          .replace(/\{\{e164\}\}/g, encodeURIComponent(e164));
        if (targetUrl === customUrl) {
          const sep = targetUrl.includes('?') ? '&' : '?';
          targetUrl = `${targetUrl}${sep}phone=${encodeURIComponent(normalizedPhone)}`;
        }
        const headers: Record<string, string> = { Accept: 'application/json' };
        if (config?.customLookupHeaderName?.trim() && config?.customLookupHeaderValue?.trim()) {
          headers[config.customLookupHeaderName.trim()] = config.customLookupHeaderValue.trim();
        }
        const res = await fetch(targetUrl, { headers, signal: AbortSignal.timeout(6_000) });
        if (!res.ok) return;
        const data = (await res.json()) as Record<string, unknown>;
        intel.providersUsed.push('Custom API');
        const owner =
          (typeof data.name === 'string' && data.name) ||
          (typeof data.owner === 'string' && data.owner) ||
          (typeof data.displayName === 'string' && data.displayName) ||
          null;
        if (owner && !intel.ownerName) intel.ownerName = owner.trim();
        if (typeof data.carrier === 'string' && data.carrier && !intel.carrier) {
          intel.carrier = data.carrier.trim();
        }
        const score =
          typeof data.fraudScore === 'number'
            ? data.fraudScore
            : typeof data.spamScore === 'number'
              ? data.spamScore
              : null;
        if (score !== null && intel.fraudScore === undefined) intel.fraudScore = score;
        if (data.spam === true || data.spammer === true) intel.spammer = true;
        const rawTags = Array.isArray(data.tags)
          ? data.tags
          : Array.isArray(data.labels)
            ? data.labels
            : [];
        for (const item of rawTags) {
          const str =
            typeof item === 'string'
              ? item.trim()
              : item && typeof item === 'object' && typeof (item as { name?: unknown }).name === 'string'
                ? String((item as { name: string }).name).trim()
                : '';
          if (str) intel.externalTags?.push(str);
        }
      })()
    );
  }

  await Promise.allSettled(jobs);

  // Zero-config free public instant-answer check (DuckDuckGo official JSON API, no key/CAPTCHA)
  if (!intel.ownerName) {
    try {
      const ddgRes = await fetch(
        `https://api.duckduckgo.com/?q=${encodeURIComponent(e164)}&format=json&no_html=1&skip_disambig=1`,
        { signal: AbortSignal.timeout(3_000) }
      );
      if (ddgRes.ok) {
        const ddg = (await ddgRes.json()) as { Heading?: string; AbstractText?: string };
        if (ddg.Heading && ddg.Heading.trim().length >= 2) {
          intel.providersUsed.push('Public Web');
          intel.ownerName = ddg.Heading.trim();
        }
      }
    } catch {
      // ignore network timeout
    }
  }

  return intel.providersUsed.length > 0 ? intel : null;
}

export function buildAutoTags(params: {
  normalizedPhone?: string;
  whatsapp: WhatsAppNumberLookup;
  external?: ExternalLookupIntel | null;
}): PhoneAutoTag[] {
  const { normalizedPhone, whatsapp, external } = params;
  const out: PhoneAutoTag[] = [];
  const seen = new Set<string>();
  const pushUnique = (tag: PhoneAutoTag) => {
    const clean = tag.label.trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ ...tag, label: clean });
  };

  // 1. Built-in verified Indonesian public/official directory (zero config, instant)
  if (normalizedPhone) {
    const dirHit = lookupBuiltInDirectory(normalizedPhone);
    if (dirHit) {
      pushUnique({
        label: dirHit.name,
        category: dirHit.category,
        source: 'public_directory',
        sourceLabel: dirHit.orgType,
      });
    }
  }

  // 2. WhatsApp Contact / Business / PushName
  if (whatsapp.contactName) {
    pushUnique({
      label: whatsapp.contactName,
      category: 'personal',
      source: 'whatsapp_contact',
      sourceLabel: 'Kontak WA',
    });
  }
  if (whatsapp.verifiedName) {
    pushUnique({
      label: whatsapp.verifiedName,
      category: 'business',
      source: 'wa_business',
      sourceLabel: 'WA Business',
    });
  }
  if (whatsapp.pushName) {
    pushUnique({
      label: whatsapp.pushName,
      category: 'personal',
      source: 'whatsapp_contact',
      sourceLabel: 'PushName WA',
    });
  }
  for (const grp of (whatsapp.sharedGroups ?? []).slice(0, 3)) {
    pushUnique({
      label: `Grup: ${grp}`,
      category: 'other',
      source: 'whatsapp_contact',
      sourceLabel: 'Grup Bersama WA',
    });
  }
  if (whatsapp.businessProfile?.category) {
    pushUnique({
      label: whatsapp.businessProfile.category,
      category: 'business',
      source: 'wa_business',
      sourceLabel: 'Kategori WA Biz',
    });
  }

  // 3. Auto-extract handles & domains from WA Bio & Business description
  const textPool = [
    whatsapp.about ?? '',
    whatsapp.businessProfile?.description ?? '',
    ...(whatsapp.businessProfile?.website ?? []),
  ].join(' ');
  const handleMatches = textPool.match(/@[A-Za-z0-9_.]{3,28}/g) ?? [];
  for (const handle of handleMatches.slice(0, 3)) {
    pushUnique({
      label: handle,
      category: 'business',
      source: 'wa_bio',
      sourceLabel: 'Bio WA',
    });
  }
  const urlMatches = textPool.match(/https?:\/\/([a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/g) ?? [];
  for (const rawUrl of urlMatches.slice(0, 2)) {
    try {
      const host = new URL(rawUrl).hostname.replace(/^www\./, '');
      if (host && !/wa\.me|whatsapp\.com/i.test(host)) {
        pushUnique({
          label: host,
          category: 'business',
          source: 'wa_bio',
          sourceLabel: 'Website WA',
        });
      }
    } catch {
      // ignore
    }
  }
  if (external?.ownerName) {
    pushUnique({
      label: external.ownerName,
      category: external.spammer ? 'spam' : 'personal',
      source: 'external_api',
      sourceLabel: external.providersUsed[0] ?? 'API Intel',
    });
  }
  if (external?.spammer || external?.recentAbuse) {
    pushUnique({
      label: 'Terindikasi Spam / Abuse',
      category: 'spam',
      source: 'external_api',
      sourceLabel: external.providersUsed[0] ?? 'API Intel',
    });
  }
  if (external?.voip) {
    pushUnique({
      label: 'Nomor VoIP / Virtual',
      category: 'other',
      source: 'external_api',
      sourceLabel: external.providersUsed[0] ?? 'API Intel',
    });
  }
  for (const t of external?.externalTags ?? []) {
    pushUnique({
      label: t,
      category: /scam|penipu|fraud/i.test(t)
        ? 'scam'
        : /spam|telemarket|pinjol/i.test(t)
          ? 'spam'
          : /kurir|jne|jnt|sicepat|gojek|grab|shopee/i.test(t)
            ? 'courier'
            : 'other',
      source: 'external_api',
      sourceLabel: external?.providersUsed.at(-1) ?? 'API Intel',
    });
  }

  return out;
}

export function resolveDisplayName(params: {
  normalizedPhone?: string;
  whatsapp: WhatsAppNumberLookup;
  external?: ExternalLookupIntel | null;
  tags: PhoneTagRecord[];
}): string | null {
  const dirHit = params.normalizedPhone ? lookupBuiltInDirectory(params.normalizedPhone) : null;
  return (
    dirHit?.name ||
    params.whatsapp.contactName ||
    params.whatsapp.verifiedName ||
    params.whatsapp.pushName ||
    params.external?.ownerName ||
    params.tags[0]?.label ||
    null
  );
}

export function buildOsintLinks(norm: NormalizedPhoneInfo): PhoneOsintLink[] {
  const localNum = norm.nationalNumber;
  const e164 = norm.e164;
  return [
    {
      id: 'google-exact',
      label: 'Cari di Google',
      url: `https://www.google.com/search?q=${encodeURIComponent(`"${localNum}" OR "${e164}"`)}`,
      desc: 'Cek jejak nomor di web & media sosial',
    },
    {
      id: 'google-scam',
      label: 'Cek Laporan Penipuan',
      url: `https://www.google.com/search?q=${encodeURIComponent(`"${localNum}" penipu OR scam OR spam OR pinjol`)}`,
      desc: 'Cari laporan publik penipuan/spam',
    },
    {
      id: 'truecaller',
      label: 'Truecaller Web',
      url: `https://www.truecaller.com/search/${norm.country.code.toLowerCase()}/${encodeURIComponent(localNum)}`,
      desc: 'Buka pencarian direktori Truecaller',
    },
    {
      id: 'cekrekening',
      label: 'CekRekening Kominfo',
      url: 'https://cekrekening.id/home',
      desc: 'Portal resmi laporan penipuan Kominfo',
    },
    {
      id: 'wa-direct',
      label: 'Buka Chat WA',
      url: `https://wa.me/${norm.normalizedPhone}`,
      desc: 'Buka langsung di WhatsApp Web / App',
    },
  ];
}

export function assessPhoneRisk(params: {
  normalizedPhone?: string;
  whatsapp: WhatsAppNumberLookup;
  tags: PhoneTagRecord[];
  carrier: PhoneLookupResult['carrier'];
  external?: ExternalLookupIntel | null;
}): PhoneRiskAssessment {
  const { normalizedPhone, whatsapp, tags, carrier, external } = params;
  let score = 60;
  const signals: string[] = [];

  const dirHit = normalizedPhone ? lookupBuiltInDirectory(normalizedPhone) : null;
  if (dirHit) {
    score += 30;
    signals.push(`Nomor resmi terverifikasi di direktori Indonesia: ${dirHit.name} (${dirHit.orgType}).`);
  }

  const scamCount = tags.filter((t) => t.category === 'scam').length;
  const spamCount = tags.filter((t) => t.category === 'spam').length;
  const trustedCount = tags.filter((t) => ['personal', 'business', 'vip', 'courier'].includes(t.category)).length;

  if (scamCount > 0) {
    score -= Math.min(55, scamCount * 35);
    signals.push(`${scamCount} tag lokal menandai nomor ini sebagai Penipu/Scam.`);
  }
  if (spamCount > 0) {
    score -= Math.min(35, spamCount * 18);
    signals.push(`${spamCount} tag lokal menandai nomor ini sebagai Spam / Telemarketing.`);
  }
  if (trustedCount > 0) {
    score += Math.min(25, trustedCount * 12);
    signals.push(`Memiliki ${trustedCount} tag kontak terpercaya di buku tag lokal.`);
  }

  if (whatsapp.contactName) {
    score += 12;
    signals.push(`Tersimpan di kontak WhatsApp kamu sebagai "${whatsapp.contactName}".`);
  } else if (whatsapp.pushName) {
    score += 6;
    signals.push(`Terdeteksi PushName WhatsApp "${whatsapp.pushName}".`);
  }
  if (whatsapp.sharedGroups && whatsapp.sharedGroups.length > 0) {
    score += 4;
    signals.push(`Berada di ${whatsapp.sharedGroups.length} grup WhatsApp yang sama (${whatsapp.sharedGroups.slice(0, 2).join(', ')}).`);
  }

  if (whatsapp.checked) {
    if (whatsapp.registered === true) {
      score += 4;
      signals.push('Nomor aktif & terdaftar di WhatsApp.');
      if (whatsapp.isBusiness) {
        score += 12;
        const cat = whatsapp.businessProfile?.category ? ` (${whatsapp.businessProfile.category})` : '';
        signals.push(`Menggunakan akun WhatsApp Business${cat}.`);
      }
      if (whatsapp.profilePicUrl) {
        score += 2;
        signals.push('Foto profil WhatsApp dapat dilihat publik.');
      }
    } else if (whatsapp.registered === false) {
      score -= 8;
      signals.push('Nomor tidak terdaftar di WhatsApp.');
    }
  } else {
    signals.push('WhatsApp belum terhubung — cek identitas WA live dilewati.');
  }

  if (carrier.lineType === 'mobile') {
    signals.push(`Nomor seluler valid (${carrier.name}).`);
  } else if (carrier.lineType === 'landline') {
    signals.push(`Nomor telepon tetap (${carrier.name}).`);
  } else if (carrier.lineType === 'toll_free') {
    signals.push('Nomor layanan Call Center / Bebas Pulsa.');
  }

  if (external) {
    const srcLabel = external.providersUsed.join(' + ');
    if (typeof external.fraudScore === 'number') {
      if (external.fraudScore >= 80) {
        score -= 40;
        signals.push(`${srcLabel}: Skor risiko tinggi (${external.fraudScore}/100).`);
      } else if (external.fraudScore >= 50) {
        score -= 18;
        signals.push(`${srcLabel}: Skor risiko sedang (${external.fraudScore}/100).`);
      } else {
        score += 10;
        signals.push(`${srcLabel}: Reputasi bersih (fraud score ${external.fraudScore}/100).`);
      }
    }
    if (external.spammer || external.recentAbuse) {
      score -= 30;
      signals.push(`${srcLabel}: Terdeteksi laporan spam / penyalahgunaan terbaru.`);
    }
    if (external.voip) {
      score -= 15;
      signals.push(`${srcLabel}: Terdeteksi sebagai nomor VoIP / virtual.`);
    }
    if (external.ownerName) {
      signals.push(`${srcLabel}: Nama terdaftar "${external.ownerName}".`);
    }
  }

  score = Math.max(0, Math.min(100, Math.round(score)));

  let level: PhoneRiskAssessment['level'] = 'neutral';
  if (scamCount > 0 || external?.spammer || score <= 30) {
    level = 'danger';
  } else if (spamCount > 0 || external?.recentAbuse || score < 50) {
    level = 'caution';
  } else if (score >= 72) {
    level = 'safe';
  }

  return {
    level,
    trustScore: score,
    signals,
    externalSource: external?.providersUsed.join(', ') ?? null,
  };
}
