import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_WATERMARK_CONFIG,
  applyWatermarkToImageBuffer,
  applyWatermarkToVideoBuffer,
  buildWatermarkSvg,
  getWatermarkCapabilities,
  prepareMediaWithWatermark,
  renderWatermarkPreviewBuffer,
  renderWatermarkVideoPreviewBuffer,
  resolveWatermarkText,
  sanitizeWatermarkConfig,
} from '../src/server/engine/watermark.js';

const execFileAsync = promisify(execFile);

async function createSampleMp4Buffer(): Promise<Buffer> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'relayhub-sample-mp4-'));
  const outPath = path.join(dir, 'sample.mp4');
  try {
    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-hide_banner',
        '-loglevel',
        'error',
        '-f',
        'lavfi',
        '-i',
        'color=c=0x102030:s=320x240:d=0.4:r=15',
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-movflags',
        '+faststart',
        outPath,
      ],
      { timeout: 20_000, windowsHide: true }
    );
    return fs.readFileSync(outPath);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function extractFirstFramePng(mp4Buf: Buffer): Promise<Buffer> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'relayhub-frame-'));
  const inPath = path.join(dir, 'in.mp4');
  const outPath = path.join(dir, 'frame.png');
  try {
    fs.writeFileSync(inPath, mp4Buf);
    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-hide_banner',
        '-loglevel',
        'error',
        '-i',
        inPath,
        '-frames:v',
        '1',
        outPath,
      ],
      { timeout: 15_000, windowsHide: true }
    );
    return fs.readFileSync(outPath);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

describe('Auto Watermark Engine (Image & Video)', () => {
  it('defaults applyToVideo to true and allows explicit false override', () => {
    expect(sanitizeWatermarkConfig({}).applyToVideo).toBe(true);
    expect(sanitizeWatermarkConfig({ enabled: true, applyToVideo: false }).applyToVideo).toBe(false);
  });

  it('builds SVG with pill background in logo mode and respects logoScale in logo-text mode', () => {
    const fakeLogo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const logoSvg = buildWatermarkSvg(
      720,
      420,
      { ...DEFAULT_WATERMARK_CONFIG, enabled: true, mode: 'logo', bgEnabled: true },
      fakeLogo
    ).toString('utf8');
    expect(logoSvg).toContain('<rect ');
    expect(logoSvg).toContain('<image ');

    const smallLogoText = buildWatermarkSvg(
      720,
      420,
      { ...DEFAULT_WATERMARK_CONFIG, enabled: true, mode: 'logo-text', logoScale: 1, text: '@relayhub' },
      fakeLogo
    ).toString('utf8');
    const largeLogoText = buildWatermarkSvg(
      720,
      420,
      { ...DEFAULT_WATERMARK_CONFIG, enabled: true, mode: 'logo-text', logoScale: 9, text: '@relayhub' },
      fakeLogo
    ).toString('utf8');

    const smallW = Number(smallLogoText.match(/<image[^>]*width="(\d+)"/)?.[1] ?? 0);
    const largeW = Number(largeLogoText.match(/<image[^>]*width="(\d+)"/)?.[1] ?? 0);
    expect(largeW).toBeGreaterThan(smallW);
  });

  it('preserves original PNG mimeType when watermark is disabled', async () => {
    const png1x1 = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64'
    );
    const res = await applyWatermarkToImageBuffer(png1x1, {
      ...DEFAULT_WATERMARK_CONFIG,
      enabled: false,
    });
    expect(res.mimeType).toBe('image/png');
    expect(res.buffer.equals(png1x1)).toBe(true);
  });

  it('renders server watermark previews across 16:9, 1:1, and 9:16 aspect ratios', async () => {
    const caps = await getWatermarkCapabilities();
    if (!caps.sharp) return;

    const cfg = { ...DEFAULT_WATERMARK_CONFIG, enabled: true, text: '@relayhub' };
    const [p169, p11, p916] = await Promise.all([
      renderWatermarkPreviewBuffer(cfg, 'dark', undefined, '16:9'),
      renderWatermarkPreviewBuffer(cfg, 'light', undefined, '1:1'),
      renderWatermarkPreviewBuffer(cfg, 'dark', undefined, '9:16'),
    ]);

    expect(p169.byteLength).toBeGreaterThan(1000);
    expect(p11.byteLength).toBeGreaterThan(1000);
    expect(p916.byteLength).toBeGreaterThan(1000);
  }, 45_000);

  it('resolves dynamic template variables, custom drag coordinates, outline stroke, pillColor, and tileSpacing', () => {
    const resolved = resolveWatermarkText('{{author}} · {{channel}} ({{source}}) {{date}}', {
      authorHandle: '@infotech_id',
      channelName: 'Saluran Tech',
      sourceName: 'X Feed',
      now: new Date('2026-12-15T10:30:00Z'),
    });
    expect(resolved).toContain('@infotech_id');
    expect(resolved).toContain('Saluran Tech');
    expect(resolved).toContain('X Feed');
    expect(resolved).toContain('2026');

    const outlineSvg = buildWatermarkSvg(
      1000,
      500,
      {
        ...DEFAULT_WATERMARK_CONFIG,
        enabled: true,
        position: 'custom',
        customX: 30,
        customY: 70,
        backdropStyle: 'outline',
        bgEnabled: false,
        text: '{{channel}}',
      },
      null,
      { channelName: 'Berita Cepat' }
    ).toString('utf8');
    expect(outlineSvg).toContain('Berita Cepat');
    expect(outlineSvg).toContain('paint-order="stroke"');
    expect(outlineSvg).toContain('translate(300, 350)');

    const pillSvg = buildWatermarkSvg(800, 400, {
      ...DEFAULT_WATERMARK_CONFIG,
      enabled: true,
      backdropStyle: 'pill',
      pillColor: '#065F46',
      text: '@relayhub',
    }).toString('utf8');
    expect(pillSvg).toContain('fill="#065F46"');

    const denseTile = buildWatermarkSvg(800, 400, {
      ...DEFAULT_WATERMARK_CONFIG,
      enabled: true,
      position: 'tile',
      tileSpacing: 1,
      text: '@wm',
    }).toString('utf8');
    const airyTile = buildWatermarkSvg(800, 400, {
      ...DEFAULT_WATERMARK_CONFIG,
      enabled: true,
      position: 'tile',
      tileSpacing: 10,
      text: '@wm',
    }).toString('utf8');
    const denseCount = (denseTile.match(/<text/g) ?? []).length;
    const airyCount = (airyTile.match(/<text/g) ?? []).length;
    expect(denseCount).toBeGreaterThan(airyCount);
  });

  it('renders live FFmpeg sample video preview buffer when FFmpeg is available', async () => {
    const caps = await getWatermarkCapabilities();
    if (!caps.videoWatermarkReady) return;

    const vidBuf = await renderWatermarkVideoPreviewBuffer(
      {
        ...DEFAULT_WATERMARK_CONFIG,
        enabled: true,
        applyToVideo: true,
        backdropStyle: 'outline',
        text: '@relayhub · {{channel}}',
      },
      'dark',
      undefined,
      '9:16',
      { channelName: 'Reels Channel' }
    );
    expect(vidBuf.byteLength).toBeGreaterThan(2000);
    expect(vidBuf.subarray(0, 32).toString('latin1')).toContain('ftyp');
  }, 30_000);

  it('stamps watermark onto video buffers (direct, local upload, and remote URL) when FFmpeg is available', async () => {
    const caps = await getWatermarkCapabilities();
    if (!caps.videoWatermarkReady) return;

    const sampleMp4 = await createSampleMp4Buffer();
    const cfg = {
      ...DEFAULT_WATERMARK_CONFIG,
      enabled: true,
      applyToVideo: true,
      text: '@RELAYHUB_WM',
      position: 'center' as const,
      opacity: 0.95,
      size: 6,
      color: '#FFFFFF',
      bgEnabled: true,
    };

    // 1. Direct applyWatermarkToVideoBuffer
    const stamped = await applyWatermarkToVideoBuffer(sampleMp4, cfg);
    expect(stamped.watermarked).toBe(true);
    expect(stamped.mimeType).toBe('video/mp4');
    expect(stamped.buffer.byteLength).toBeGreaterThan(500);
    expect(stamped.buffer.subarray(0, 32).toString('latin1')).toContain('ftyp');

    const [origFrame, stampedFrame] = await Promise.all([
      extractFirstFramePng(sampleMp4),
      extractFirstFramePng(stamped.buffer),
    ]);
    expect(stampedFrame.equals(origFrame)).toBe(false);

    // 2. Respects applyToVideo = false
    const skipped = await applyWatermarkToVideoBuffer(sampleMp4, {
      ...cfg,
      applyToVideo: false,
    });
    expect(skipped.watermarked).toBe(false);
    expect(skipped.buffer.equals(sampleMp4)).toBe(true);

    // 3. prepareMediaWithWatermark on remote video URL
    const mockFetch: typeof fetch = async () =>
      new Response(new Uint8Array(sampleMp4), {
        status: 200,
        headers: { 'Content-Type': 'video/mp4' },
      });

    const remotePrepared = await prepareMediaWithWatermark(
      [{ type: 'video', url: 'https://video.twimg.com/ext_tw_video/test.mp4' }],
      cfg,
      undefined,
      { fetchImpl: mockFetch }
    );
    expect(remotePrepared).toHaveLength(1);
    expect(remotePrepared[0].buffer).toBeDefined();
    expect(remotePrepared[0].filename).toBe('watermarked.mp4');
    expect(remotePrepared[0].mimeType).toBe('video/mp4');

    // 4. prepareMediaWithWatermark on local uploaded video
    const fakeDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'relayhub-data-'));
    try {
      const uploadsDir = path.join(fakeDataDir, 'uploads');
      fs.mkdirSync(uploadsDir, { recursive: true });
      fs.writeFileSync(path.join(uploadsDir, 'media-test.mp4'), sampleMp4);

      const localPrepared = await prepareMediaWithWatermark(
        [{ type: 'video', url: '/api/uploads/file/media-test.mp4', mimeType: 'video/mp4' }],
        cfg,
        fakeDataDir
      );
      expect(localPrepared).toHaveLength(1);
      expect(localPrepared[0].buffer).toBeDefined();
      expect(localPrepared[0].filename).toBe('watermarked.mp4');
      expect(localPrepared[0].buffer!.equals(sampleMp4)).toBe(false);
    } finally {
      fs.rmSync(fakeDataDir, { recursive: true, force: true });
    }
  }, 45_000);
});
