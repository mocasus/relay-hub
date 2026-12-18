import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

let activeMediaJobs = 0;
const MAX_CONCURRENT_MEDIA_JOBS = 2;
const MAX_QUEUED_MEDIA_JOBS = 4;
const waitQueue: Array<() => void> = [];

export function getActiveMediaJobCount(): number {
  return activeMediaJobs;
}

export async function withMediaJobSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (activeMediaJobs >= MAX_CONCURRENT_MEDIA_JOBS) {
    if (waitQueue.length >= MAX_QUEUED_MEDIA_JOBS) {
      throw new Error('Antrean proses media sedang penuh. Coba beberapa detik lagi.');
    }
    await new Promise<void>((resolve) => waitQueue.push(resolve));
  }
  activeMediaJobs += 1;
  try {
    return await fn();
  } finally {
    activeMediaJobs = Math.max(0, activeMediaJobs - 1);
    const next = waitQueue.shift();
    if (next) next();
  }
}

type SharpFn = (input?: Buffer) => import('sharp').Sharp;

async function loadSharp(): Promise<SharpFn> {
  const mod = await import('sharp');
  return (mod.default ?? mod) as unknown as SharpFn;
}

/**
 * Injects a valid WhatsApp Sticker RIFF EXIF chunk (pack name & publisher) into
 * any WebP buffer (static VP8/VP8L or animated VP8X) with zero external packages.
 */
export function injectWhatsAppStickerExif(
  webpBuffer: Buffer,
  packName = 'RelayHub',
  author = 'mocasus'
): Buffer {
  if (
    webpBuffer.length < 16 ||
    webpBuffer.subarray(0, 4).toString('ascii') !== 'RIFF' ||
    webpBuffer.subarray(8, 12).toString('ascii') !== 'WEBP'
  ) {
    return webpBuffer;
  }

  const json = JSON.stringify({
    'sticker-pack-id': `com.relayhub.${crypto.createHash('md5').update(`${packName}:${author}`).digest('hex').slice(0, 12)}`,
    'sticker-pack-name': packName.slice(0, 48) || 'RelayHub',
    'sticker-pack-publisher': author.slice(0, 48) || 'mocasus',
    emojis: ['✨'],
  });
  const jsonBuf = Buffer.from(json, 'utf8');
  const exifHeader = Buffer.from([
    0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x16, 0x00, 0x00, 0x00,
  ]);
  exifHeader.writeUInt32LE(jsonBuf.length, 14);
  const exifPayload = Buffer.concat([exifHeader, jsonBuf]);

  const exifChunkHeader = Buffer.alloc(8);
  exifChunkHeader.write('EXIF', 0, 4, 'ascii');
  exifChunkHeader.writeUInt32LE(exifPayload.length, 4);
  const exifPad = exifPayload.length % 2 === 1 ? Buffer.from([0x00]) : Buffer.alloc(0);
  const exifChunk = Buffer.concat([exifChunkHeader, exifPayload, exifPad]);

  // Parse existing RIFF chunks, drop old EXIF if any, and ensure VP8X header has EXIF flag (bit 3 = 0x08)
  const chunks: Array<{ fourcc: string; data: Buffer }> = [];
  let offset = 12;
  while (offset + 8 <= webpBuffer.length) {
    const fourcc = webpBuffer.subarray(offset, offset + 4).toString('ascii');
    const size = webpBuffer.readUInt32LE(offset + 4);
    const dataStart = offset + 8;
    const dataEnd = Math.min(webpBuffer.length, dataStart + size);
    const rawChunk = webpBuffer.subarray(offset, dataEnd + (size % 2 === 1 && dataEnd < webpBuffer.length ? 1 : 0));
    if (fourcc !== 'EXIF') {
      chunks.push({ fourcc, data: Buffer.from(rawChunk) });
    }
    offset = dataStart + size + (size % 2);
  }

  const vp8xIdx = chunks.findIndex((c) => c.fourcc === 'VP8X');
  if (vp8xIdx >= 0 && chunks[vp8xIdx].data.length >= 18) {
    // Set EXIF bit (0x08) in VP8X flags byte (byte 8 of chunk)
    chunks[vp8xIdx].data[8] = chunks[vp8xIdx].data[8] | 0x08;
  } else {
    // Wrap simple VP8/VP8L inside a valid 18-byte VP8X chunk (512x512 canvas with alpha + EXIF flags)
    const vp8x = Buffer.alloc(18);
    vp8x.write('VP8X', 0, 4, 'ascii');
    vp8x.writeUInt32LE(10, 4);
    vp8x[8] = 0x10 | 0x08; // alpha (0x10) + EXIF (0x08)
    // Canvas width - 1 (511) & height - 1 (511) as 24-bit little endian
    vp8x.writeUIntLE(511, 12, 3);
    vp8x.writeUIntLE(511, 15, 3);
    chunks.unshift({ fourcc: 'VP8X', data: vp8x });
  }

  const body = Buffer.concat([...chunks.map((c) => c.data), exifChunk]);
  const riff = Buffer.alloc(12);
  riff.write('RIFF', 0, 4, 'ascii');
  riff.writeUInt32LE(4 + body.length, 4);
  riff.write('WEBP', 8, 4, 'ascii');
  return Buffer.concat([riff, body]);
}

export async function imageToStickerWebp(
  inputBuffer: Buffer,
  packName = 'RelayHub',
  author = 'mocasus'
): Promise<Buffer> {
  const sharp = await loadSharp();
  const webp = await sharp(inputBuffer)
    .rotate()
    .resize(512, 512, {
      fit: 'contain',
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .webp({ quality: 82, effort: 4 })
    .toBuffer();
  return injectWhatsAppStickerExif(webp, packName, author);
}

export async function stickerToPngBuffer(webpBuffer: Buffer): Promise<Buffer> {
  const sharp = await loadSharp();
  return sharp(webpBuffer).png({ compressionLevel: 7 }).toBuffer();
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function wrapBratLines(text: string, maxCharsPerLine: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxCharsPerLine) {
      current = `${current} ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, 6);
}

/** Generates a crisp iconic Brat-style text sticker (512x512 WebP with WhatsApp EXIF) */
export async function renderBratSticker(
  rawText: string,
  packName = 'RelayHub',
  author = 'mocasus'
): Promise<Buffer> {
  const cleaned = rawText.trim().slice(0, 120);
  if (!cleaned) {
    throw new Error('Masukkan teks untuk stiker brat. Contoh: .brat santai dulu');
  }
  const sharp = await loadSharp();
  const len = cleaned.length;
  const maxCols = len <= 12 ? 10 : len <= 28 ? 14 : 18;
  const lines = wrapBratLines(cleaned, maxCols);
  const fontSize = len <= 10 ? 84 : len <= 24 ? 64 : len <= 50 ? 50 : 40;
  const lineHeight = Math.round(fontSize * 1.18);
  const totalHeight = lines.length * lineHeight;
  const startY = Math.round((512 - totalHeight) / 2 + fontSize * 0.84);

  const tspans = lines
    .map(
      (line, idx) =>
        `<tspan x="256" y="${startY + idx * lineHeight}">${escapeXml(line)}</tspan>`
    )
    .join('');

  const svg = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
      <rect x="18" y="18" width="476" height="476" rx="44" fill="#FFFFFF" stroke="#E4E4E7" stroke-width="4"/>
      <text text-anchor="middle" font-family="Arial Narrow, Arial, Helvetica, sans-serif" font-weight="700" font-size="${fontSize}" letter-spacing="-1.2" fill="#09090B">
        ${tspans}
      </text>
    </svg>`,
    'utf8'
  );

  const webp = await sharp(svg)
    .resize(512, 512)
    .webp({ quality: 88, effort: 4 })
    .toBuffer();
  return injectWhatsAppStickerExif(webp, packName, author);
}

export async function videoToAnimatedStickerWebp(
  inputBuffer: Buffer,
  packName = 'RelayHub',
  author = 'mocasus'
): Promise<Buffer> {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'relayhub-stk-'));
  const inPath = path.join(tmpDir, 'in.mp4');
  const outPath = path.join(tmpDir, 'out.webp');
  try {
    await fs.writeFile(inPath, inputBuffer);
    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-i',
        inPath,
        '-t',
        '7',
        '-vf',
        'scale=512:512:force_original_aspect_ratio=decrease,fps=12,pad=512:512:-1:-1:color=0x00000000',
        '-vcodec',
        'libwebp',
        '-lossless',
        '0',
        '-compression_level',
        '4',
        '-q:v',
        '55',
        '-loop',
        '0',
        '-preset',
        'default',
        '-an',
        '-vsync',
        '0',
        outPath,
      ],
      { timeout: 35_000, maxBuffer: 10 * 1024 * 1024 }
    );
    const rawWebp = await fs.readFile(outPath);
    if (rawWebp.length > 980 * 1024) {
      throw new Error('Stiker animasi terlalu besar (> 980 KB). Kirim klip yang lebih pendek (≤ 5 detik).');
    }
    return injectWhatsAppStickerExif(rawWebp, packName, author);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function extractMp3FromBuffer(inputBuffer: Buffer): Promise<Buffer> {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'relayhub-mp3-'));
  const inPath = path.join(tmpDir, 'in.mp4');
  const outPath = path.join(tmpDir, 'out.mp3');
  try {
    await fs.writeFile(inPath, inputBuffer);
    await execFileAsync(
      'ffmpeg',
      ['-y', '-i', inPath, '-vn', '-acodec', 'libmp3lame', '-b:a', '128k', outPath],
      { timeout: 35_000, maxBuffer: 10 * 1024 * 1024 }
    );
    return await fs.readFile(outPath);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}
