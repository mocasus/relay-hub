import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { resolveTikTokMedia } from '../tiktok-media.js';
import { extractMp3FromBuffer } from './media-tools.js';

const execFileAsync = promisify(execFile);
const MAX_BOT_DOWNLOAD_BYTES = 24 * 1024 * 1024;
const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export type DownloadedMediaResult =
  | {
      kind: 'video';
      buffer: Buffer;
      caption: string;
      filename: string;
      platform: 'tiktok' | 'x' | 'instagram' | 'youtube';
    }
  | {
      kind: 'images';
      buffers: Buffer[];
      caption: string;
      platform: 'tiktok' | 'x' | 'instagram' | 'youtube';
    };

let cachedYtDlpPath: string | null | undefined = undefined;

function getLocalYtDlpCandidates(dataDir?: string): string[] {
  const binName = process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp';
  const candidates: string[] = [];
  if (dataDir) {
    candidates.push(path.join(dataDir, 'bin', binName));
  }
  candidates.push(path.resolve(process.cwd(), 'data', 'bin', binName));
  candidates.push(binName);
  return Array.from(new Set(candidates));
}

export async function resolveYtDlpBinary(dataDir?: string): Promise<string | null> {
  if (cachedYtDlpPath !== undefined && cachedYtDlpPath !== null) {
    if (cachedYtDlpPath === 'yt-dlp' || cachedYtDlpPath === 'yt-dlp.exe' || fsSync.existsSync(cachedYtDlpPath)) {
      return cachedYtDlpPath;
    }
  }
  for (const candidate of getLocalYtDlpCandidates(dataDir)) {
    if (path.isAbsolute(candidate)) {
      try {
        const st = fsSync.statSync(candidate);
        if (st.isFile() && st.size > 100_000) {
          cachedYtDlpPath = candidate;
          return candidate;
        }
      } catch {
        // not present at this path
      }
      continue;
    }
    try {
      await execFileAsync(candidate, ['--version'], { timeout: 4_000 });
      cachedYtDlpPath = candidate;
      return candidate;
    } catch {
      // try next candidate
    }
  }
  cachedYtDlpPath = null;
  return null;
}

export async function hasYtDlp(dataDir?: string): Promise<boolean> {
  return Boolean(await resolveYtDlpBinary(dataDir));
}

async function fetchBufferWithLimit(url: string, maxBytes = MAX_BOT_DOWNLOAD_BYTES): Promise<Buffer> {
  const res = await fetch(url, {
    headers: { 'User-Agent': DEFAULT_UA },
    redirect: 'follow',
    signal: AbortSignal.timeout(25_000),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} saat mengunduh media.`);
  }
  const lenHeader = Number(res.headers.get('content-length') ?? 0);
  if (lenHeader > maxBytes) {
    throw new Error(`Ukuran media terlalu besar (${(lenHeader / (1024 * 1024)).toFixed(1)} MB > 24 MB).`);
  }
  const arr = await res.arrayBuffer();
  const buf = Buffer.from(arr);
  if (buf.length > maxBytes) {
    throw new Error(`Ukuran media melebihi batas 24 MB.`);
  }
  if (buf.length === 0) {
    throw new Error('File media kosong.');
  }
  return buf;
}

async function resolveXPostMedia(rawUrl: string): Promise<DownloadedMediaResult | null> {
  const match = rawUrl.match(
    /(?:x\.com|twitter\.com|fxtwitter\.com|vxtwitter\.com)\/(?:i\/web\/|([A-Za-z0-9_]+)\/)?status\/(\d+)/i
  );
  if (!match) return null;
  const handle = match[1] || 'i';
  const tweetId = match[2];

  // Strategy 1: FxTwitter API
  try {
    const res = await fetch(`https://api.fxtwitter.com/${handle}/status/${tweetId}`, {
      headers: { 'User-Agent': DEFAULT_UA, Accept: 'application/json' },
      signal: AbortSignal.timeout(12_000),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        tweet?: {
          text?: string;
          author?: { screen_name?: string; name?: string };
          media?: {
            videos?: Array<{ url?: string; format?: string }>;
            photos?: Array<{ url?: string }>;
          };
        };
      };
      const tweet = data.tweet;
      if (tweet?.media) {
        const authorTag = tweet.author?.screen_name ? `@${tweet.author.screen_name}` : `@${handle}`;
        const snippet = (tweet.text || '').replace(/https?:\/\/t\.co\/\S+/g, '').trim().slice(0, 260);
        const caption = `*X / Twitter* · ${authorTag}${snippet ? `\n${snippet}` : ''}`;

        const firstVideo = tweet.media.videos?.find((v) => typeof v.url === 'string' && v.url.startsWith('http'));
        if (firstVideo?.url) {
          const buffer = await fetchBufferWithLimit(firstVideo.url);
          return {
            kind: 'video',
            buffer,
            caption,
            filename: `x-${tweetId}.mp4`,
            platform: 'x',
          };
        }

        const photos = (tweet.media.photos ?? [])
          .map((p) => p.url)
          .filter((u): u is string => typeof u === 'string' && u.startsWith('http'))
          .slice(0, 4);
        if (photos.length > 0) {
          const buffers = await Promise.all(photos.map((u) => fetchBufferWithLimit(u, 10 * 1024 * 1024)));
          return {
            kind: 'images',
            buffers,
            caption,
            platform: 'x',
          };
        }
      }
    }
  } catch {
    // fall through to VxTwitter
  }

  // Strategy 2: VxTwitter API fallback
  try {
    const res = await fetch(`https://api.vxtwitter.com/${handle}/status/${tweetId}`, {
      headers: { 'User-Agent': DEFAULT_UA, Accept: 'application/json' },
      signal: AbortSignal.timeout(12_000),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        text?: string;
        user_screen_name?: string;
        media_extended?: Array<{ type?: string; url?: string }>;
      };
      const items = data.media_extended ?? [];
      if (items.length > 0) {
        const authorTag = data.user_screen_name ? `@${data.user_screen_name}` : `@${handle}`;
        const snippet = (data.text || '').replace(/https?:\/\/t\.co\/\S+/g, '').trim().slice(0, 260);
        const caption = `*X / Twitter* · ${authorTag}${snippet ? `\n${snippet}` : ''}`;
        const vid = items.find((m) => (m.type === 'video' || m.type === 'gif') && m.url?.startsWith('http'));
        if (vid?.url) {
          const buffer = await fetchBufferWithLimit(vid.url);
          return {
            kind: 'video',
            buffer,
            caption,
            filename: `x-${tweetId}.mp4`,
            platform: 'x',
          };
        }
        const imgs = items
          .filter((m) => m.type === 'image' && m.url?.startsWith('http'))
          .map((m) => m.url!)
          .slice(0, 4);
        if (imgs.length > 0) {
          const buffers = await Promise.all(imgs.map((u) => fetchBufferWithLimit(u, 10 * 1024 * 1024)));
          return {
            kind: 'images',
            buffers,
            caption,
            platform: 'x',
          };
        }
      }
    }
  } catch {
    // fall through to yt-dlp
  }

  return null;
}

async function resolveInstagramEmbedFallback(rawUrl: string): Promise<DownloadedMediaResult | null> {
  try {
    // Follow /share/reel/... redirects first if needed
    let resolvedUrl = rawUrl;
    if (/\/share\//i.test(rawUrl)) {
      const head = await fetch(rawUrl, {
        headers: { 'User-Agent': DEFAULT_UA },
        redirect: 'follow',
        signal: AbortSignal.timeout(10_000),
      });
      resolvedUrl = head.url || rawUrl;
    }
    const scMatch = resolvedUrl.match(/instagram\.com\/(?:p|reel|reels|tv)\/([A-Za-z0-9_-]+)/i);
    if (!scMatch?.[1]) return null;
    const shortcode = scMatch[1];

    const res = await fetch(`https://www.instagram.com/p/${shortcode}/embed/captioned/`, {
      headers: {
        'User-Agent': DEFAULT_UA,
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) return null;
    const html = await res.text();

    const unescapeJsonUrl = (raw: string) =>
      raw
        .replace(/\\u0026/g, '&')
        .replace(/\\\//g, '/')
        .replace(/&amp;/g, '&');

    const videoMatch =
      html.match(/"video_url":"(https:[^"]+)"/) ||
      html.match(/<video[^>]+src="(https:[^"]+)"/i);
    if (videoMatch?.[1]) {
      const videoUrl = unescapeJsonUrl(videoMatch[1]);
      const buffer = await fetchBufferWithLimit(videoUrl);
      return {
        kind: 'video',
        buffer,
        caption: `*Instagram* · Diunduh oleh RelayHub`,
        filename: `ig-${shortcode}.mp4`,
        platform: 'instagram',
      };
    }

    const imgMatch =
      html.match(/"display_url":"(https:[^"]+)"/) ||
      html.match(/class="EmbeddedMediaImage"[^>]+src="(https:[^"]+)"/i);
    if (imgMatch?.[1]) {
      const imgUrl = unescapeJsonUrl(imgMatch[1]);
      const buffer = await fetchBufferWithLimit(imgUrl, 12 * 1024 * 1024);
      return {
        kind: 'images',
        buffers: [buffer],
        caption: `*Instagram* · Diunduh oleh RelayHub`,
        platform: 'instagram',
      };
    }
  } catch {
    return null;
  }
  return null;
}

async function resolveWithYtDlp(
  url: string,
  platform: 'tiktok' | 'x' | 'instagram' | 'youtube',
  dataDir?: string
): Promise<DownloadedMediaResult | null> {
  const bin = await resolveYtDlpBinary(dataDir);
  if (!bin) return null;
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'relayhub-dl-'));
  const outTemplate = path.join(tmpDir, 'media.%(ext)s');
  try {
    const formatArg =
      platform === 'youtube'
        ? 'bv*[height<=720][ext=mp4][filesize<22M]+ba[ext=m4a]/b[height<=720][ext=mp4][filesize<24M]/b[ext=mp4][filesize<24M]/b[filesize<24M]/best[height<=480]'
        : 'bv*[ext=mp4][filesize<22M]+ba[ext=m4a]/b[ext=mp4][filesize<24M]/b[filesize<24M]/best';

    const { stdout } = await execFileAsync(
      bin,
      [
        '--no-playlist',
        '--no-warnings',
        '--geo-bypass',
        '--max-filesize',
        '24M',
        '-f',
        formatArg,
        '--merge-output-format',
        'mp4',
        '--print',
        'after_move:%(title)s',
        '-o',
        outTemplate,
        url,
      ],
      { timeout: 55_000, maxBuffer: 10 * 1024 * 1024 }
    );
    const files = await fs.readdir(tmpDir);
    const target = files.find((f) => /\.(mp4|mkv|webm|mov|jpg|jpeg|png|webp)$/i.test(f));
    if (!target) return null;
    const full = path.join(tmpDir, target);
    const buf = await fs.readFile(full);
    if (buf.length > MAX_BOT_DOWNLOAD_BYTES) {
      throw new Error('File hasil unduhan melebihi batas 24 MB.');
    }
    const rawTitle = stdout.trim().split(/\r?\n/).pop()?.trim() || '';
    const cleanTitle = rawTitle && rawTitle !== 'NA' ? rawTitle.slice(0, 140) : '';
    const labelMap: Record<typeof platform, string> = {
      tiktok: 'TikTok',
      x: 'X / Twitter',
      instagram: 'Instagram',
      youtube: 'YouTube',
    };
    const caption = cleanTitle
      ? `*${labelMap[platform]}* · ${cleanTitle}`
      : `*${labelMap[platform]}* · Diunduh oleh RelayHub`;

    if (/\.(jpg|jpeg|png|webp)$/i.test(target)) {
      return {
        kind: 'images',
        buffers: [buf],
        caption,
        platform,
      };
    }
    return {
      kind: 'video',
      buffer: buf,
      caption,
      filename: `${platform}-${Date.now()}.mp4`,
      platform,
    };
  } catch (err) {
    // Allow fallback strategy to try if yt-dlp failed
    const msg = err instanceof Error ? err.message : String(err);
    if (/melebihi batas 24 MB/i.test(msg)) throw err;
    return null;
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function downloadSocialMedia(
  url: string,
  platform: 'tiktok' | 'x' | 'instagram' | 'youtube',
  dataDir?: string
): Promise<DownloadedMediaResult> {
  if (platform === 'tiktok') {
    const resolved = await resolveTikTokMedia(url, { maxBytes: MAX_BOT_DOWNLOAD_BYTES });
    if (resolved?.kind === 'video') {
      return {
        kind: 'video',
        buffer: resolved.buffer,
        caption: `*TikTok (No-WM)* · Diunduh oleh RelayHub`,
        filename: resolved.filename,
        platform: 'tiktok',
      };
    }
    if (resolved?.kind === 'images' && resolved.items.length > 0) {
      const buffers = await Promise.all(
        resolved.items.slice(0, 4).map((it) => fetchBufferWithLimit(it.url, 10 * 1024 * 1024))
      );
      return {
        kind: 'images',
        buffers,
        caption: `*TikTok Slideshow* (${buffers.length} foto)`,
        platform: 'tiktok',
      };
    }
    const ytFallback = await resolveWithYtDlp(url, 'tiktok', dataDir);
    if (ytFallback) return ytFallback;
    throw new Error('Gagal mengunduh media TikTok (link mungkin privat atau sedang dibatasi).');
  }

  if (platform === 'x') {
    const xMedia = await resolveXPostMedia(url);
    if (xMedia) return xMedia;
    const ytFallback = await resolveWithYtDlp(url, 'x', dataDir);
    if (ytFallback) return ytFallback;
    throw new Error('Post X/Twitter tidak memiliki foto/video publik atau tidak dapat diunduh.');
  }

  if (platform === 'instagram') {
    const ytRes = await resolveWithYtDlp(url, 'instagram', dataDir);
    if (ytRes) return ytRes;
    const embedRes = await resolveInstagramEmbedFallback(url);
    if (embedRes) return embedRes;
    throw new Error('Gagal mengunduh Instagram (pastikan postingan/Reels bersifat publik & ukuran ≤ 24 MB).');
  }

  // YouTube
  const ytRes = await resolveWithYtDlp(url, 'youtube', dataDir);
  if (ytRes) return ytRes;

  const installed = await hasYtDlp(dataDir);
  if (!installed) {
    throw new Error('Mesin `yt-dlp` belum ditemukan di server.');
  }
  throw new Error('Gagal mengunduh YouTube (video terlalu panjang/besar > 24 MB atau dibatasi usia/wilayah).');
}

export async function downloadSocialAudioMp3(
  url: string,
  platform: 'tiktok' | 'x' | 'instagram' | 'youtube',
  dataDir?: string
): Promise<{ buffer: Buffer; filename: string }> {
  // Fast path: extract MP3 directly with yt-dlp (works even for long YouTube songs!)
  const bin = await resolveYtDlpBinary(dataDir);
  if (bin) {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'relayhub-ytmp3-'));
    const outTemplate = path.join(tmpDir, 'audio.%(ext)s');
    try {
      await execFileAsync(
        bin,
        [
          '--no-playlist',
          '--no-warnings',
          '--geo-bypass',
          '-x',
          '--audio-format',
          'mp3',
          '--audio-quality',
          '128K',
          '--max-filesize',
          '20M',
          '-o',
          outTemplate,
          url,
        ],
        { timeout: 55_000, maxBuffer: 10 * 1024 * 1024 }
      );
      const files = await fs.readdir(tmpDir);
      const mp3File = files.find((f) => /\.mp3$/i.test(f));
      if (mp3File) {
        const buf = await fs.readFile(path.join(tmpDir, mp3File));
        if (buf.length > 0 && buf.length <= MAX_BOT_DOWNLOAD_BYTES) {
          return {
            buffer: buf,
            filename: `${platform}-audio-${Date.now()}.mp3`,
          };
        }
      }
    } catch {
      // fall through to generic video download + ffmpeg extraction
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  const media = await downloadSocialMedia(url, platform, dataDir);
  if (media.kind !== 'video') {
    throw new Error('Link tersebut berisi gambar, bukan video/audio.');
  }
  const mp3 = await extractMp3FromBuffer(media.buffer);
  return {
    buffer: mp3,
    filename: `${platform}-audio-${Date.now()}.mp3`,
  };
}
