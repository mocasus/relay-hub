import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');

const compId = process.argv[2] || 'RelayHubShowcase';
const outputRel = process.argv[3] || 'out/relayhub-showcase.mp4';
const fps = process.argv[4] || '30';
const keepPreviewDir = process.argv.includes('--keep-frames');

const outputPath = resolve(rootDir, outputRel);
const framesRel = `out/frames-${compId.toLowerCase()}`;
const framesDir = resolve(rootDir, framesRel);

mkdirSync(dirname(outputPath), { recursive: true });
rmSync(framesDir, { recursive: true, force: true });

console.log(`[render] Rendering ${compId} frames via Remotion...`);
const remotionCli = resolve(rootDir, 'node_modules', '@remotion', 'cli', 'remotion-cli.js');
const seqRes = spawnSync(
  process.execPath,
  [
    remotionCli,
    'render',
    'src/index.ts',
    compId,
    framesRel,
    '--sequence',
    '--concurrency=2',
    '--image-format=jpeg',
    '--jpeg-quality=92',
  ],
  { cwd: rootDir, stdio: 'inherit' }
);

if (seqRes.status !== 0) {
  process.exit(seqRes.status ?? 1);
}

const files = readdirSync(framesDir)
  .filter((f) => /^element-\d+\.jpeg$/.test(f))
  .sort();

if (files.length === 0) {
  console.error('[render] No JPEG frames found in', framesDir);
  process.exit(1);
}

const firstMatch = files[0].match(/^element-(\d+)\.jpeg$/);
const digits = firstMatch ? firstMatch[1].length : 3;
const inputPattern = join(framesDir, `element-%0${digits}d.jpeg`);

console.log(`[render] Encoding ${files.length} frames to ${outputRel} via FFmpeg...`);
const ffRes = spawnSync(
  'ffmpeg',
  [
    '-y',
    '-framerate',
    String(fps),
    '-i',
    inputPattern,
    '-c:v',
    'libx264',
    '-preset',
    'medium',
    '-crf',
    '18',
    '-pix_fmt',
    'yuv420p',
    '-movflags',
    '+faststart',
    outputPath,
  ],
  { cwd: rootDir, stdio: 'inherit' }
);

if (!keepPreviewDir) {
  rmSync(framesDir, { recursive: true, force: true });
}

if (ffRes.status !== 0) {
  process.exit(ffRes.status ?? 1);
}

if (existsSync(outputPath)) {
  const bytes = statSync(outputPath).size;
  console.log(`[render] Done: ${outputPath} (${(bytes / (1024 * 1024)).toFixed(2)} MB)`);
}
