import type {
  PhoneLookupResult,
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

// Sorted longest dialCode first so 852/886/971 match before 8/9
const SORTED_COUNTRIES = [...COUNTRY_CODES].sort((a, b) => b.dialCode.length - a.dialCode.length);

const ID_MOBILE_PREFIXES: Record<string, { brand: string; name: string }> = {
  // Telkomsel
  '0811': { brand: 'Telkomsel', name: 'Telkomsel (Kartu Halo)' },
  '0812': { brand: 'Telkomsel', name: 'Telkomsel (SimPATI / Halo)' },
  '0813': { brand: 'Telkomsel', name: 'Telkomsel (SimPATI)' },
  '0821': { brand: 'Telkomsel', name: 'Telkomsel (SimPATI)' },
  '0822': { brand: 'Telkomsel', name: 'Telkomsel (Loop / SimPATI)' },
  '0823': { brand: 'Telkomsel', name: 'Telkomsel (Kartu AS)' },
  '0851': { brand: 'Telkomsel', name: 'Telkomsel / by.U' },
  '0852': { brand: 'Telkomsel', name: 'Telkomsel (Kartu AS)' },
  '0853': { brand: 'Telkomsel', name: 'Telkomsel (Kartu AS)' },
  // Indosat Ooredoo Hutchison (IM3)
  '0814': { brand: 'Indosat', name: 'Indosat Ooredoo (M2 Broadband)' },
  '0815': { brand: 'Indosat', name: 'Indosat Ooredoo (Mentari / Matrix)' },
  '0816': { brand: 'Indosat', name: 'Indosat Ooredoo (Mentari / Matrix)' },
  '0855': { brand: 'Indosat', name: 'Indosat Ooredoo (Matrix)' },
  '0856': { brand: 'Indosat', name: 'Indosat Ooredoo (IM3)' },
  '0857': { brand: 'Indosat', name: 'Indosat Ooredoo (IM3)' },
  '0858': { brand: 'Indosat', name: 'Indosat Ooredoo (Mentari)' },
  // XL Axiata
  '0817': { brand: 'XL Axiata', name: 'XL Axiata' },
  '0818': { brand: 'XL Axiata', name: 'XL Axiata' },
  '0819': { brand: 'XL Axiata', name: 'XL Axiata' },
  '0859': { brand: 'XL Axiata', name: 'XL Axiata' },
  '0877': { brand: 'XL Axiata', name: 'XL Axiata' },
  '0878': { brand: 'XL Axiata', name: 'XL Axiata' },
  // Axis (XL Axiata)
  '0831': { brand: 'Axis', name: 'Axis (XL Axiata)' },
  '0832': { brand: 'Axis', name: 'Axis (XL Axiata)' },
  '0833': { brand: 'Axis', name: 'Axis (XL Axiata)' },
  '0838': { brand: 'Axis', name: 'Axis (XL Axiata)' },
  // Tri (3 / IOH)
  '0895': { brand: 'Tri (3)', name: 'Tri (3 Indonesia / IOH)' },
  '0896': { brand: 'Tri (3)', name: 'Tri (3 Indonesia / IOH)' },
  '0897': { brand: 'Tri (3)', name: 'Tri (3 Indonesia / IOH)' },
  '0898': { brand: 'Tri (3)', name: 'Tri (3 Indonesia / IOH)' },
  '0899': { brand: 'Tri (3)', name: 'Tri (3 Indonesia / IOH)' },
  // Smartfren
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
  if (!hasPlus && digitsOnly.startsWith('00') && digitsOnly.length > 8) {
    normalized = digitsOnly.slice(2);
  } else if (!hasPlus && digitsOnly.startsWith('0')) {
    // Default Indonesian local format (08xx / 021xxx -> 62xxx)
    normalized = `62${digitsOnly.slice(1)}`;
  } else if (!hasPlus && digitsOnly.startsWith('8') && digitsOnly.length >= 9 && digitsOnly.length <= 13) {
    // User typed 81234567890 without leading 0 or 62
    normalized = `62${digitsOnly}`;
  }

  const valid = normalized.length >= 8 && normalized.length <= 15;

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
  const e164 = valid ? `+${normalized}` : `+${normalized}`;
  const formatted = valid ? formatGroupedDigits(country.dialCode, subscriber) : trimmed;

  let carrier: PhoneLookupResult['carrier'] = {
    brand: 'Tidak diketahui',
    name: country.code === 'ID' ? 'Operator Indonesia (tidak terdaftar)' : `Operator ${country.name}`,
    lineType: 'unknown',
    prefix: nationalNumber.slice(0, 4),
  };

  if (country.code === 'ID') {
    if (nationalNumber.startsWith('0800') || subscriber.startsWith('1500')) {
      carrier = {
        brand: 'Layanan Bebas Pulsa / Call Center',
        name: 'Toll-Free / Call Center Indonesia',
        lineType: 'toll_free',
        prefix: nationalNumber.slice(0, 4),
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

export interface ExternalReputationData {
  source: string;
  fraudScore?: number;
  voip?: boolean;
  active?: boolean;
  carrier?: string;
}

export async function fetchOptionalExternalReputation(
  normalizedPhone: string
): Promise<ExternalReputationData | null> {
  const apiKey = process.env.IPQS_API_KEY?.trim();
  if (!apiKey) return null;
  try {
    const res = await fetch(
      `https://www.ipqualityscore.com/api/json/phone/${encodeURIComponent(apiKey)}/${encodeURIComponent(normalizedPhone)}`,
      { signal: AbortSignal.timeout(4_500) }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      success?: boolean;
      fraud_score?: number;
      VOIP?: boolean;
      active?: boolean;
      carrier?: string;
    };
    if (!data.success) return null;
    return {
      source: 'IPQualityScore',
      fraudScore: typeof data.fraud_score === 'number' ? data.fraud_score : undefined,
      voip: Boolean(data.VOIP),
      active: typeof data.active === 'boolean' ? data.active : undefined,
      carrier: data.carrier || undefined,
    };
  } catch {
    return null;
  }
}

export function assessPhoneRisk(params: {
  whatsapp: WhatsAppNumberLookup;
  tags: PhoneTagRecord[];
  carrier: PhoneLookupResult['carrier'];
  external?: ExternalReputationData | null;
}): PhoneRiskAssessment {
  const { whatsapp, tags, carrier, external } = params;
  let score = 60;
  const signals: string[] = [];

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

  if (whatsapp.checked) {
    if (whatsapp.registered === true) {
      score += 10;
      signals.push('Nomor aktif & terdaftar di WhatsApp.');
      if (whatsapp.isBusiness) {
        score += 10;
        const cat = whatsapp.businessProfile?.category ? ` (${whatsapp.businessProfile.category})` : '';
        signals.push(`Menggunakan akun WhatsApp Business${cat}.`);
      }
      if (whatsapp.profilePicUrl) {
        score += 5;
        signals.push('Foto profil WhatsApp dapat dilihat publik.');
      }
    } else if (whatsapp.registered === false) {
      score -= 8;
      signals.push('Nomor tidak terdaftar di WhatsApp.');
    }
  } else {
    signals.push('WhatsApp belum terhubung — cek identitas WA dilewati (hanya analisis operator & tag lokal).');
  }

  if (carrier.lineType === 'mobile') {
    signals.push(`Nomor seluler valid (${carrier.name}).`);
  } else if (carrier.lineType === 'landline') {
    signals.push(`Nomor telepon tetap (${carrier.name}).`);
  } else if (carrier.lineType === 'toll_free') {
    signals.push('Nomor layanan Call Center / Bebas Pulsa.');
  }

  if (external) {
    if (typeof external.fraudScore === 'number') {
      if (external.fraudScore >= 80) {
        score -= 40;
        signals.push(`${external.source}: Skor risiko tinggi (${external.fraudScore}/100).`);
      } else if (external.fraudScore >= 50) {
        score -= 18;
        signals.push(`${external.source}: Skor risiko sedang (${external.fraudScore}/100).`);
      } else {
        score += 10;
        signals.push(`${external.source}: Reputasi bersih (fraud score ${external.fraudScore}/100).`);
      }
    }
    if (external.voip) {
      score -= 15;
      signals.push(`${external.source}: Terdeteksi sebagai nomor VoIP / virtual.`);
    }
  }

  score = Math.max(0, Math.min(100, Math.round(score)));

  let level: PhoneRiskAssessment['level'] = 'neutral';
  if (scamCount > 0 || score <= 30) {
    level = 'danger';
  } else if (spamCount > 0 || score < 50) {
    level = 'caution';
  } else if (score >= 72) {
    level = 'safe';
  }

  return {
    level,
    trustScore: score,
    signals,
    externalSource: external?.source ?? null,
  };
}
