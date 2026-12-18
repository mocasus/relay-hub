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

export async function audioToVoiceNoteOgg(inputBuffer: Buffer): Promise<Buffer> {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'relayhub-vn-'));
  const inPath = path.join(tmpDir, 'in.media');
  const outPath = path.join(tmpDir, 'out.ogg');
  try {
    await fs.writeFile(inPath, inputBuffer);
    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-i',
        inPath,
        '-vn',
        '-ac',
        '1',
        '-ar',
        '48000',
        '-c:a',
        'libopus',
        '-b:a',
        '64k',
        '-application',
        'voip',
        outPath,
      ],
      { timeout: 35_000, maxBuffer: 10 * 1024 * 1024 }
    );
    return await fs.readFile(outPath);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Generates a crisp WhatsApp-style Quote Chat bubble sticker (512x512 WebP with EXIF).
 */
export async function renderQuoteChatSticker(opts: {
  senderName: string;
  text: string;
  packName?: string;
  author?: string;
}): Promise<Buffer> {
  const cleanedText = opts.text.trim().slice(0, 220);
  if (!cleanedText) {
    throw new Error('Masukkan teks atau reply pesan untuk membuat stiker quote (.qc).');
  }
  const senderName = (opts.senderName || 'RelayHub User').trim().slice(0, 26);
  const initials = senderName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('') || 'U';

  const palette = ['#10B981', '#0EA5E9', '#8B5CF6', '#F59E0B', '#EC4899', '#14B8A6'];
  const colorIdx = senderName.split('').reduce((acc, c) => acc + c.charCodeAt(0), 0) % palette.length;
  const accent = palette[colorIdx];

  const lines = wrapBratLines(cleanedText, 22).slice(0, 7);
  const fontSize = lines.length <= 2 ? 32 : lines.length <= 4 ? 27 : 23;
  const lineHeight = Math.round(fontSize * 1.32);
  const bubblePaddingY = 26;
  const nameHeight = 36;
  const textBlockHeight = lines.length * lineHeight;
  const bubbleHeight = Math.min(430, Math.max(150, bubblePaddingY * 2 + nameHeight + textBlockHeight + 22));
  const bubbleY = Math.round((512 - bubbleHeight) / 2);
  const bubbleX = 98;
  const bubbleW = 394;

  const now = new Date();
  const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

  const tspans = lines
    .map(
      (line, idx) =>
        `<tspan x="${bubbleX + 24}" y="${bubbleY + 68 + idx * lineHeight}">${escapeXml(line)}</tspan>`
    )
    .join('');

  const svg = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
      <defs>
        <filter id="shadow" x="-10%" y="-10%" width="125%" height="125%">
          <feDropShadow dx="0" dy="8" stdDeviation="10" flood-color="#000000" flood-opacity="0.32"/>
        </filter>
      </defs>
      <circle cx="52" cy="${bubbleY + 34}" r="34" fill="${accent}" filter="url(#shadow)"/>
      <text x="52" y="${bubbleY + 44}" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="26" fill="#FFFFFF">${escapeXml(initials)}</text>
      <path d="M ${bubbleX - 10} ${bubbleY + 14} L ${bubbleX + 8} ${bubbleY + 6} L ${bubbleX + 8} ${bubbleY + 32} Z" fill="#1F2C34"/>
      <rect x="${bubbleX}" y="${bubbleY}" width="${bubbleW}" height="${bubbleHeight}" rx="24" fill="#1F2C34" stroke="#2D3D46" stroke-width="2" filter="url(#shadow)"/>
      <text x="${bubbleX + 24}" y="${bubbleY + 38}" font-family="Arial, Helvetica, sans-serif" font-weight="700" font-size="22" fill="${accent}">${escapeXml(senderName)}</text>
      <text font-family="Arial, Helvetica, sans-serif" font-weight="500" font-size="${fontSize}" fill="#E9EDEF">
        ${tspans}
      </text>
      <text x="${bubbleX + bubbleW - 22}" y="${bubbleY + bubbleHeight - 16}" text-anchor="end" font-family="Arial, Helvetica, sans-serif" font-size="16" fill="#8696A0">${timeStr}</text>
    </svg>`,
    'utf8'
  );

  const sharp = await loadSharp();
  const webp = await sharp(svg)
    .resize(512, 512)
    .webp({ quality: 90, effort: 4 })
    .toBuffer();
  return injectWhatsAppStickerExif(webp, opts.packName ?? 'RelayHub', opts.author ?? 'mocasus');
}

/**
 * Overlays classic bold white Impact-style meme text (top & bottom) onto an image
 * and returns a 512x512 WhatsApp WebP sticker with EXIF.
 */
export async function renderStickerMeme(
  inputBuffer: Buffer,
  topText: string,
  bottomText: string,
  packName = 'RelayHub',
  author = 'mocasus'
): Promise<Buffer> {
  const top = topText.trim().toUpperCase().slice(0, 70);
  const bottom = bottomText.trim().toUpperCase().slice(0, 70);
  if (!top && !bottom) {
    throw new Error('Masukkan teks meme. Contoh: .smeme ATAS | BAWAH');
  }

  const sharp = await loadSharp();
  const basePng = await sharp(inputBuffer)
    .rotate()
    .resize(512, 512, { fit: 'cover', position: 'centre' })
    .png()
    .toBuffer();

  const buildLines = (str: string) => wrapBratLines(str, 15).slice(0, 2);
  const topLines = top ? buildLines(top) : [];
  const bottomLines = bottom ? buildLines(bottom) : [];
  const fontSize = 46;
  const lineH = 52;

  const topSvg = topLines
    .map(
      (line, idx) =>
        `<text x="256" y="${58 + idx * lineH}" text-anchor="middle" font-family="Impact, Arial Black, Arial, sans-serif" font-weight="900" font-size="${fontSize}" fill="#FFFFFF" stroke="#000000" stroke-width="8" paint-order="stroke" stroke-linejoin="round">${escapeXml(line)}</text>`
    )
    .join('');

  const bottomStartY = 512 - 22 - (bottomLines.length - 1) * lineH;
  const bottomSvg = bottomLines
    .map(
      (line, idx) =>
        `<text x="256" y="${bottomStartY + idx * lineH}" text-anchor="middle" font-family="Impact, Arial Black, Arial, sans-serif" font-weight="900" font-size="${fontSize}" fill="#FFFFFF" stroke="#000000" stroke-width="8" paint-order="stroke" stroke-linejoin="round">${escapeXml(line)}</text>`
    )
    .join('');

  const overlay = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">${topSvg}${bottomSvg}</svg>`,
    'utf8'
  );

  const webp = await sharp(basePng)
    .composite([{ input: overlay, top: 0, left: 0 }])
    .webp({ quality: 86, effort: 4 })
    .toBuffer();
  return injectWhatsAppStickerExif(webp, packName, author);
}

/**
 * Local Auto-HD Photo Enhancer: Lanczos3 smart upscale (up to 2048px) + unsharp mask + contrast boost.
 */
export async function enhancePhotoHd(
  inputBuffer: Buffer
): Promise<{ buffer: Buffer; before: { width: number; height: number }; after: { width: number; height: number } }> {
  const sharp = await loadSharp();
  const meta = await sharp(inputBuffer).rotate().metadata();
  const origW = meta.width ?? 640;
  const origH = meta.height ?? 640;
  const maxDim = Math.max(origW, origH);
  const scale = maxDim < 1024 ? 2 : maxDim < 1600 ? 1.5 : 1.2;
  const targetW = Math.min(2048, Math.round(origW * scale));
  const targetH = Math.min(2048, Math.round(origH * scale));

  const out = await sharp(inputBuffer)
    .rotate()
    .resize(targetW, targetH, { kernel: 'lanczos3', fit: 'inside', withoutEnlargement: false })
    .modulate({ saturation: 1.08, brightness: 1.02 })
    .sharpen({ sigma: 1.2, m1: 0.8, m2: 2.2 })
    .jpeg({ quality: 92, mozjpeg: true })
    .toBuffer();

  const outMeta = await sharp(out).metadata();
  return {
    buffer: out,
    before: { width: origW, height: origH },
    after: { width: outMeta.width ?? targetW, height: outMeta.height ?? targetH },
  };
}

export async function compressImageBuffer(
  inputBuffer: Buffer
): Promise<{ buffer: Buffer; beforeBytes: number; afterBytes: number }> {
  const sharp = await loadSharp();
  const out = await sharp(inputBuffer)
    .rotate()
    .resize(1280, 1280, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 68, mozjpeg: true })
    .toBuffer();
  return { buffer: out, beforeBytes: inputBuffer.length, afterBytes: out.length };
}

export async function compressVideoBuffer(
  inputBuffer: Buffer
): Promise<{ buffer: Buffer; beforeBytes: number; afterBytes: number }> {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'relayhub-cmp-'));
  const inPath = path.join(tmpDir, 'in.mp4');
  const outPath = path.join(tmpDir, 'out.mp4');
  try {
    await fs.writeFile(inPath, inputBuffer);
    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-i',
        inPath,
        '-vf',
        "scale='min(720,iw)':-2",
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '29',
        '-movflags',
        '+faststart',
        '-c:a',
        'aac',
        '-b:a',
        '96k',
        outPath,
      ],
      { timeout: 60_000, maxBuffer: 10 * 1024 * 1024 }
    );
    const out = await fs.readFile(outPath);
    return { buffer: out, beforeBytes: inputBuffer.length, afterBytes: out.length };
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function generateQrPngBuffer(content: string): Promise<Buffer> {
  const cleaned = content.trim().slice(0, 1200);
  if (!cleaned) {
    throw new Error('Masukkan teks atau URL untuk dibuat QR Code. Contoh: .qr https://github.com/mocasus/relay-hub');
  }
  const QRCode = (await import('qrcode')).default;
  return QRCode.toBuffer(cleaned, {
    type: 'png',
    width: 640,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: { dark: '#09090B', light: '#FFFFFF' },
  });
}
