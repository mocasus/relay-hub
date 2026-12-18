const FETCH_TIMEOUT_MS = 10_000;

async function fetchJson<T>(url: string, headers?: Record<string, string>): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'RelayHubBot/2.3 (https://github.com/mocasus/relay-hub)',
        ...headers,
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchText(url: string): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'RelayHubBot/2.3 (https://github.com/mocasus/relay-hub)',
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Safe recursive-descent arithmetic evaluator (zero eval / Function).
 * Supports +, -, *, /, ^, %, parentheses, unary +/-, and sqrt/abs/round/floor/ceil.
 * Also supports natural shorthand like "15% of 400000" or "250.000 x 3".
 */
export function evaluateSafeMath(rawInput: string): { normalized: string; value: number; formatted: string } {
  let expr = rawInput.trim();
  if (!expr || expr.length > 200) {
    throw new Error('Masukkan perhitungan valid. Contoh: .calc (250000 * 1.11) / 3');
  }

  // Natural Indonesian / English shorthands
  expr = expr
    .replace(/,/g, '.')
    .replace(/[×xX](?=\s*[\d(])/g, '*')
    .replace(/÷/g, '/')
    .replace(/(\d+(?:\.\d+)?)\s*%\s*(?:of|dari)\s*(\d+(?:\.\d+)?)/gi, '(($1 / 100) * $2)')
    .replace(/(\d+(?:\.\d+)?)\s*%/g, '($1 / 100)');

  type Token =
    | { type: 'num'; value: number }
    | { type: 'op'; value: string }
    | { type: 'ident'; value: string }
    | { type: 'lparen' }
    | { type: 'rparen' };

  const tokens: Token[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let start = i;
      let dots = 0;
      while (i < expr.length && /[0-9.]/.test(expr[i])) {
        if (expr[i] === '.') dots += 1;
        i += 1;
      }
      if (dots > 1) throw new Error('Format angka tidak valid.');
      const num = Number(expr.slice(start, i));
      if (!Number.isFinite(num)) throw new Error('Angka tidak valid.');
      tokens.push({ type: 'num', value: num });
      continue;
    }
    if (/[a-zA-Z]/.test(ch)) {
      let start = i;
      while (i < expr.length && /[a-zA-Z]/.test(expr[i])) i += 1;
      const ident = expr.slice(start, i).toLowerCase();
      if (!['sqrt', 'abs', 'round', 'floor', 'ceil', 'pi'].includes(ident)) {
        throw new Error(`Fungsi "${ident}" tidak didukung.`);
      }
      tokens.push({ type: 'ident', value: ident });
      continue;
    }
    if ('+-*/^'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i += 1;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen' });
      i += 1;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen' });
      i += 1;
      continue;
    }
    throw new Error(`Karakter "${ch}" tidak diizinkan dalam kalkulator.`);
  }

  let pos = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  const parseExpr = (): number => {
    let left = parseTerm();
    while (peek()?.type === 'op' && (peek() as { value: string }).value.match(/^[+-]$/)) {
      const op = (consume() as { value: string }).value;
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  };

  const parseTerm = (): number => {
    let left = parsePower();
    while (peek()?.type === 'op' && (peek() as { value: string }).value.match(/^[*/]$/)) {
      const op = (consume() as { value: string }).value;
      const right = parsePower();
      if (op === '/' && right === 0) throw new Error('Pembagian dengan nol tidak diperbolehkan.');
      left = op === '*' ? left * right : left / right;
    }
    return left;
  };

  const parsePower = (): number => {
    let base = parseUnary();
    if (peek()?.type === 'op' && (peek() as { value: string }).value === '^') {
      consume();
      const exp = parsePower();
      base = Math.pow(base, exp);
    }
    return base;
  };

  const parseUnary = (): number => {
    if (peek()?.type === 'op' && (peek() as { value: string }).value === '+') {
      consume();
      return parseUnary();
    }
    if (peek()?.type === 'op' && (peek() as { value: string }).value === '-') {
      consume();
      return -parseUnary();
    }
    return parsePrimary();
  };

  const parsePrimary = (): number => {
    const tok = peek();
    if (!tok) throw new Error('Ekspresi tidak lengkap.');
    if (tok.type === 'num') {
      consume();
      return tok.value;
    }
    if (tok.type === 'ident') {
      consume();
      if (tok.value === 'pi') return Math.PI;
      if (peek()?.type !== 'lparen') throw new Error(`Gunakan tanda kurung untuk ${tok.value}(...).`);
      consume();
      const arg = parseExpr();
      if (peek()?.type !== 'rparen') throw new Error('Tanda kurung tutup ")" kurang.');
      consume();
      if (tok.value === 'sqrt') {
        if (arg < 0) throw new Error('Akar kuadrat bilangan negatif tidak didukung.');
        return Math.sqrt(arg);
      }
      if (tok.value === 'abs') return Math.abs(arg);
      if (tok.value === 'round') return Math.round(arg);
      if (tok.value === 'floor') return Math.floor(arg);
      return Math.ceil(arg);
    }
    if (tok.type === 'lparen') {
      consume();
      const inner = parseExpr();
      if (peek()?.type !== 'rparen') throw new Error('Tanda kurung tutup ")" kurang.');
      consume();
      return inner;
    }
    throw new Error('Sintaks perhitungan tidak valid.');
  };

  const result = parseExpr();
  if (pos < tokens.length) {
    throw new Error('Sintaks perhitungan tidak valid.');
  }
  if (!Number.isFinite(result)) {
    throw new Error('Hasil perhitungan di luar batas angka.');
  }

  const rounded = Math.abs(result - Math.round(result)) < 1e-10 ? Math.round(result) : Number(result.toFixed(6));
  const formatted = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 6 }).format(rounded);
  return { normalized: expr, value: rounded, formatted };
}

/**
 * Parses human durations like "30s", "15m", "2h", "2j", "1h30m", "1d", "10menit", "2jam".
 * Clamped to [10 seconds, 30 days].
 */
export function parseReminderDuration(rawToken: string): number | null {
  const token = rawToken.trim().toLowerCase();
  if (!token) return null;

  const regex = /(\d+)\s*(detik|dtk|sec|s|menit|mnt|min|m|jam|hr|h|j|hari|day|d)/g;
  let totalMs = 0;
  let matchedChars = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(token)) !== null) {
    const amount = Number(match[1]);
    const unit = match[2];
    matchedChars += match[0].length;
    if (!Number.isFinite(amount) || amount <= 0) return null;
    if (unit === 's' || unit === 'sec' || unit === 'dtk' || unit === 'detik') {
      totalMs += amount * 1000;
    } else if (unit === 'm' || unit === 'min' || unit === 'mnt' || unit === 'menit') {
      totalMs += amount * 60_000;
    } else if (unit === 'h' || unit === 'hr' || unit === 'j' || unit === 'jam') {
      totalMs += amount * 3_600_000;
    } else if (unit === 'd' || unit === 'day' || unit === 'hari') {
      totalMs += amount * 86_400_000;
    }
  }

  if (matchedChars !== token.replace(/\s+/g, '').length && matchedChars !== token.length) {
    return null;
  }
  if (totalMs < 10_000 || totalMs > 30 * 86_400_000) {
    return null;
  }
  return totalMs;
}

export function formatDurationId(ms: number): string {
  const totalSec = Math.max(1, Math.round(ms / 1000));
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(`${days} hari`);
  if (hours > 0) parts.push(`${hours} jam`);
  if (mins > 0) parts.push(`${mins} menit`);
  if (secs > 0 && days === 0 && hours === 0) parts.push(`${secs} detik`);
  return parts.join(' ') || '0 detik';
}

const VALID_LANG_CODES = new Set([
  'id', 'en', 'ja', 'ko', 'zh', 'zh-cn', 'zh-tw', 'ar', 'fr', 'de', 'es', 'pt', 'ru', 'th', 'vi', 'ms', 'nl', 'it', 'tr', 'hi', 'jv', 'su',
]);

export function parseTranslateInput(rawArgs: string, fallbackText?: string): { targetLang: string; text: string } {
  const trimmed = rawArgs.trim();
  const tokens = trimmed.split(/\s+/).filter(Boolean);
  if (tokens.length >= 1 && VALID_LANG_CODES.has(tokens[0].toLowerCase())) {
    const targetLang = tokens[0].toLowerCase();
    const rest = trimmed.slice(tokens[0].length).trim();
    const text = rest || (fallbackText ?? '').trim();
    return { targetLang, text };
  }
  return {
    targetLang: 'id',
    text: trimmed || (fallbackText ?? '').trim(),
  };
}

export async function translateText(
  text: string,
  targetLang = 'id'
): Promise<{ translated: string; sourceLang: string; targetLang: string }> {
  const cleaned = text.trim().slice(0, 2500);
  if (!cleaned) {
    throw new Error('Masukkan teks atau reply pesan untuk diterjemahkan. Contoh: .tr en Halo dunia');
  }
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${encodeURIComponent(
    targetLang
  )}&dt=t&q=${encodeURIComponent(cleaned)}`;
  const data = await fetchJson<unknown[]>(url);
  const segments = Array.isArray(data?.[0]) ? (data[0] as unknown[][]) : [];
  const translated = segments
    .map((seg) => (typeof seg?.[0] === 'string' ? seg[0] : ''))
    .join('')
    .trim();
  const sourceLang = typeof data?.[2] === 'string' ? data[2] : 'auto';
  if (!translated) {
    throw new Error('Gagal menerjemahkan teks.');
  }
  return { translated, sourceLang, targetLang };
}

function wmoWeatherLabel(code: number): string {
  if (code === 0) return '☀️ Cerah';
  if (code <= 2) return '🌤️ Cerah Berawan';
  if (code === 3) return '☁️ Mendung';
  if (code === 45 || code === 48) return '🌫️ Berkabut';
  if (code >= 51 && code <= 57) return '🌦️ Gerimis';
  if (code >= 61 && code <= 65) return '🌧️ Hujan';
  if (code >= 66 && code <= 67) return '🌧️ Hujan Dingin';
  if (code >= 71 && code <= 77) return '❄️ Salju';
  if (code >= 80 && code <= 82) return '⛈️ Hujan Deras';
  if (code >= 95) return '🌩️ Badai Petir';
  return '🌥️ Berawan';
}

export interface WeatherReport {
  city: string;
  country: string;
  tempC: number;
  feelsLikeC: number;
  humidity: number;
  windKmh: number;
  condition: string;
  forecast: Array<{ date: string; minC: number; maxC: number; condition: string }>;
}

export async function fetchWeather(cityQuery: string): Promise<WeatherReport> {
  const q = cityQuery.trim();
  if (!q) {
    throw new Error('Masukkan nama kota. Contoh: .cuaca Jakarta');
  }
  const geo = await fetchJson<{
    results?: Array<{ name: string; country?: string; admin1?: string; latitude: number; longitude: number }>;
  }>(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=1&language=id&format=json`);

  const place = geo.results?.[0];
  if (!place) {
    throw new Error(`Kota "${q}" tidak ditemukan.`);
  }

  const meteo = await fetchJson<{
    current?: {
      temperature_2m: number;
      apparent_temperature: number;
      relative_humidity_2m: number;
      wind_speed_10m: number;
      weather_code: number;
    };
    daily?: {
      time: string[];
      weather_code: number[];
      temperature_2m_min: number[];
      temperature_2m_max: number[];
    };
  }>(
    `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=3`
  );

  if (!meteo.current) {
    throw new Error('Data cuaca tidak tersedia saat ini.');
  }

  const forecast: WeatherReport['forecast'] = [];
  const days = meteo.daily?.time ?? [];
  for (let idx = 0; idx < Math.min(3, days.length); idx += 1) {
    forecast.push({
      date: days[idx],
      minC: Math.round(meteo.daily?.temperature_2m_min?.[idx] ?? 0),
      maxC: Math.round(meteo.daily?.temperature_2m_max?.[idx] ?? 0),
      condition: wmoWeatherLabel(meteo.daily?.weather_code?.[idx] ?? 0),
    });
  }

  return {
    city: place.admin1 && place.admin1 !== place.name ? `${place.name}, ${place.admin1}` : place.name,
    country: place.country ?? '',
    tempC: Math.round(meteo.current.temperature_2m * 10) / 10,
    feelsLikeC: Math.round(meteo.current.apparent_temperature * 10) / 10,
    humidity: Math.round(meteo.current.relative_humidity_2m),
    windKmh: Math.round(meteo.current.wind_speed_10m * 10) / 10,
    condition: wmoWeatherLabel(meteo.current.weather_code),
    forecast,
  };
}

export interface BmkgQuakeInfo {
  tanggal: string;
  jam: string;
  magnitude: string;
  kedalaman: string;
  wilayah: string;
  potensi: string;
  dirasakan: string;
  coordinates: string;
  shakemapUrl: string | null;
}

export async function fetchBmkgLatestQuake(): Promise<BmkgQuakeInfo> {
  const data = await fetchJson<{
    Infogempa?: {
      gempa?: {
        Tanggal?: string;
        Jam?: string;
        Magnitude?: string;
        Kedalaman?: string;
        Wilayah?: string;
        Potensi?: string;
        Dirasakan?: string;
        Lintang?: string;
        Bujur?: string;
        Shakemap?: string;
      };
    };
  }>('https://data.bmkg.go.id/DataMKG/TEWS/autogempa.json');

  const g = data.Infogempa?.gempa;
  if (!g) {
    throw new Error('Data gempa BMKG tidak tersedia saat ini.');
  }

  return {
    tanggal: g.Tanggal || '-',
    jam: g.Jam || '-',
    magnitude: g.Magnitude || '-',
    kedalaman: g.Kedalaman || '-',
    wilayah: g.Wilayah || '-',
    potensi: g.Potensi || '-',
    dirasakan: g.Dirasakan || '-',
    coordinates: [g.Lintang, g.Bujur].filter(Boolean).join(', ') || '-',
    shakemapUrl: g.Shakemap ? `https://data.bmkg.go.id/DataMKG/TEWS/${g.Shakemap}` : null,
  };
}

const ratesCache = new Map<string, { rates: Record<string, number>; updatedAt: number }>();

export async function convertCurrency(
  amount: number,
  fromCode: string,
  toCode: string
): Promise<{ amount: number; from: string; to: string; rate: number; converted: number }> {
  const from = fromCode.trim().toUpperCase();
  const to = toCode.trim().toUpperCase();
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('Masukkan nominal yang valid. Contoh: .kurs 100 USD IDR');
  }
  if (!/^[A-Z]{3}$/.test(from) || !/^[A-Z]{3}$/.test(to)) {
    throw new Error('Kode mata uang harus 3 huruf (contoh: USD, IDR, JPY, EUR, SGD, MYR).');
  }

  const cached = ratesCache.get(from);
  let rates = cached && Date.now() - cached.updatedAt < 30 * 60_000 ? cached.rates : null;
  if (!rates) {
    const res = await fetchJson<{ result?: string; rates?: Record<string, number> }>(
      `https://open.er-api.com/v6/latest/${encodeURIComponent(from)}`
    );
    if (res.result !== 'success' || !res.rates) {
      throw new Error(`Kode mata uang "${from}" tidak dikenali.`);
    }
    rates = res.rates;
    ratesCache.set(from, { rates, updatedAt: Date.now() });
  }

  const rate = rates[to];
  if (typeof rate !== 'number' || !Number.isFinite(rate)) {
    throw new Error(`Mata uang tujuan "${to}" tidak ditemukan.`);
  }
  return {
    amount,
    from,
    to,
    rate,
    converted: amount * rate,
  };
}

export interface WikiSummaryResult {
  title: string;
  description?: string;
  extract: string;
  url: string;
  lang: 'id' | 'en';
}

async function queryWikiLang(query: string, lang: 'id' | 'en'): Promise<WikiSummaryResult | null> {
  try {
    const search = await fetchJson<{
      query?: { search?: Array<{ title: string }> };
    }>(
      `https://${lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
        query
      )}&srlimit=1&format=json&utf8=1`
    );
    const topTitle = search.query?.search?.[0]?.title;
    if (!topTitle) return null;

    const summary = await fetchJson<{
      title?: string;
      description?: string;
      extract?: string;
      content_urls?: { desktop?: { page?: string } };
    }>(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(topTitle)}`);

    if (!summary.extract) return null;
    return {
      title: summary.title || topTitle,
      description: summary.description,
      extract: summary.extract.trim(),
      url: summary.content_urls?.desktop?.page || `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(topTitle)}`,
      lang,
    };
  } catch {
    return null;
  }
}

export async function fetchWikipediaSummary(query: string): Promise<WikiSummaryResult> {
  const q = query.trim();
  if (!q) {
    throw new Error('Masukkan kata kunci Wikipedia. Contoh: .wiki Majapahit');
  }
  const idResult = await queryWikiLang(q, 'id');
  if (idResult) return idResult;
  const enResult = await queryWikiLang(q, 'en');
  if (enResult) return enResult;
  throw new Error(`Artikel Wikipedia untuk "${q}" tidak ditemukan.`);
}

export async function shortenUrl(rawUrl: string): Promise<string> {
  const cleaned = rawUrl.trim();
  if (!/^https?:\/\/\S+$/i.test(cleaned)) {
    throw new Error('Masukkan URL lengkap diawali https:// atau http://. Contoh: .short https://github.com/mocasus/relay-hub');
  }
  const shortened = (
    await fetchText(`https://tinyurl.com/api-create.php?url=${encodeURIComponent(cleaned)}`)
  ).trim();
  if (!/^https?:\/\//i.test(shortened)) {
    throw new Error('Gagal memperpendek URL.');
  }
  return shortened;
}

export interface WebSearchHit {
  title: string;
  url: string;
  snippet: string;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseDuckDuckGoHtmlResults(html: string, limit = 5): WebSearchHit[] {
  const hits: WebSearchHit[] = [];
  const blocks = html.split(/class="result\s+results_links/i).slice(1);
  for (const block of blocks) {
    if (hits.length >= limit) break;
    const linkMatch = block.match(/class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
    if (!linkMatch) continue;
    let href = decodeHtmlEntities(linkMatch[1]);
    if (href.startsWith('//')) href = `https:${href}`;
    try {
      const parsed = new URL(href);
      const uddg = parsed.searchParams.get('uddg');
      if (uddg && /^https?:\/\//i.test(uddg)) {
        href = uddg;
      }
    } catch {
      // keep href as-is
    }
    if (!/^https?:\/\//i.test(href)) continue;
    const title = decodeHtmlEntities(linkMatch[2]).slice(0, 120);
    const snippetMatch = block.match(/class="result__snippet"[^>]*>([\s\S]*?)<\/(?:a|div|span)>/i);
    const snippet = snippetMatch ? decodeHtmlEntities(snippetMatch[1]).slice(0, 220) : '';
    if (!title) continue;
    hits.push({ title, url: href, snippet });
  }
  return hits;
}

export async function searchWeb(query: string, limit = 5): Promise<WebSearchHit[]> {
  const q = query.trim();
  if (!q) {
    throw new Error('Masukkan kata kunci pencarian. Contoh: .cari harga emas hari ini');
  }

  // Primary: DuckDuckGo HTML endpoint (no API key, real web results)
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}&kl=id-id`, {
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8',
        },
      });
      if (res.ok) {
        const html = await res.text();
        const hits = parseDuckDuckGoHtmlResults(html, limit);
        if (hits.length > 0) return hits;
      }
    } finally {
      clearTimeout(timer);
    }
  } catch {
    // fall through to Wikipedia search fallback
  }

  // Fallback: Wikipedia multi-result search (ID then EN)
  for (const lang of ['id', 'en'] as const) {
    try {
      const data = await fetchJson<{
        query?: { search?: Array<{ title: string; snippet?: string }> };
      }>(
        `https://${lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
          q
        )}&srlimit=${limit}&format=json&utf8=1`
      );
      const items = data.query?.search ?? [];
      if (items.length > 0) {
        return items.map((it) => ({
          title: it.title,
          snippet: decodeHtmlEntities(it.snippet ?? ''),
          url: `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(it.title.replace(/\s+/g, '_'))}`,
        }));
      }
    } catch {
      // try next lang
    }
  }

  throw new Error(`Tidak ditemukan hasil untuk "${q}".`);
}
