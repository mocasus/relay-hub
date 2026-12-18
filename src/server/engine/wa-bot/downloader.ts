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

let cachedYtDlp: boolean | null = null;

export async function hasYtDlp(): Promise<boolean> {
  if (cachedYtDlp !== null) return cachedYtDlp;
  try {
    await execFileAsync('yt-dlp', ['--version'], { timeout: 4_000 });
    cachedYtDlp = true;
  } catch {
    cachedYtDlp = false;
  }
  return cachedYtDlp;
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
  const match = rawUrl.match(/(?:x\.com|twitter\.com|fxtwitter\.com|vxtwitter\.com)\/([A-Za-z0-9_]+)\/status\/(\d+)/i);
  if (!match) return null;
  const [, handle, tweetId] = match;

  try {
    const res = await fetch(`https://api.fxtwitter.com/${handle}/status/${tweetId}`, {
      headers: { 'User-Agent': DEFAULT_UA, Accept: 'application/json' },
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) return null;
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
    if (!tweet?.media) return null;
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
  } catch {
    return null;
  }
  return null;
}

async function resolveWithYtDlp(
  url: string,
  platform: 'tiktok' | 'x' | 'instagram' | 'youtube'
): Promise<DownloadedMediaResult | null> {
  if (!(await hasYtDlp())) return null;
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'relayhub-dl-'));
  const outTemplate = path.join(tmpDir, 'media.%(ext)s');
  try {
    await execFileAsync(
      'yt-dlp',
      [
        '--no-playlist',
        '--no-warnings',
        '--max-filesize',
        '24M',
        '-f',
        'bv*[ext=mp4][filesize<24M]+ba[ext=m4a]/b[ext=mp4][filesize<24M]/b[filesize<24M]/best',
        '--merge-output-format',
        'mp4',
        '-o',
        outTemplate,
        url,
      ],
      { timeout: 38_000, maxBuffer: 10 * 1024 * 1024 }
    );
    const files = await fs.readdir(tmpDir);
    const target = files.find((f) => /\.(mp4|mkv|webm|mov|jpg|jpeg|png|webp)$/i.test(f));
    if (!target) return null;
    const full = path.join(tmpDir, target);
    const buf = await fs.readFile(full);
    if (buf.length > MAX_BOT_DOWNLOAD_BYTES) {
      throw new Error('File hasil unduhan melebihi batas 24 MB.');
    }
    if (/\.(jpg|jpeg|png|webp)$/i.test(target)) {
      return {
        kind: 'images',
        buffers: [buf],
        caption: `*${platform.toUpperCase()}* · Diunduh oleh RelayHub`,
        platform,
      };
    }
    return {
      kind: 'video',
      buffer: buf,
      caption: `*${platform.toUpperCase()}* · Diunduh oleh RelayHub`,
      filename: `${platform}-${Date.now()}.mp4`,
      platform,
    };
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function downloadSocialMedia(
  url: string,
  platform: 'tiktok' | 'x' | 'instagram' | 'youtube'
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
    const ytFallback = await resolveWithYtDlp(url, 'tiktok');
    if (ytFallback) return ytFallback;
    throw new Error('Gagal mengunduh media TikTok (link mungkin privat atau sedang dibatasi).');
  }

  if (platform === 'x') {
    const xMedia = await resolveXPostMedia(url);
    if (xMedia) return xMedia;
    const ytFallback = await resolveWithYtDlp(url, 'x');
    if (ytFallback) return ytFallback;
    throw new Error('Post X/Twitter tidak memiliki foto/video publik atau tidak dapat diunduh.');
  }

  // Instagram & YouTube: use local yt-dlp if installed on host
  const ytRes = await resolveWithYtDlp(url, platform);
  if (ytRes) return ytRes;

  const installed = await hasYtDlp();
  if (!installed) {
    throw new Error(
      `Unduh ${platform === 'youtube' ? 'YouTube' : 'Instagram'} butuh \`yt-dlp\` terpasang di komputer/server. (TikTok & X langsung jalan tanpa yt-dlp.)`
    );
  }
  throw new Error(`Gagal mengunduh media ${platform.toUpperCase()} (mungkin akun privat atau ukuran > 24 MB).`);
}

export async function downloadSocialAudioMp3(
  url: string,
  platform: 'tiktok' | 'x' | 'instagram' | 'youtube'
): Promise<{ buffer: Buffer; filename: string }> {
  const media = await downloadSocialMedia(url, platform);
  if (media.kind !== 'video') {
    throw new Error('Link tersebut berisi gambar, bukan video/audio.');
  }
  const mp3 = await extractMp3FromBuffer(media.buffer);
  return {
    buffer: mp3,
    filename: `${platform}-audio-${Date.now()}.mp3`,
  };
}
