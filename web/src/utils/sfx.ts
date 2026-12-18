export type SfxName =
  | 'click'
  | 'water'
  | 'ripple'
  | 'whooshIn'
  | 'whooshOut'
  | 'toggleOn'
  | 'toggleOff'
  | 'pop'
  | 'success'
  | 'error'
  | 'notify';

export type SfxVolume = 'subtle' | 'normal' | 'crisp';

const STORAGE_ENABLED_KEY = 'relayhub-sfx';
const STORAGE_VOLUME_KEY = 'relayhub-sfx-volume';

const VOLUME_SCALE: Record<SfxVolume, number> = {
  subtle: 0.55,
  normal: 1.0,
  crisp: 1.55,
};

let audioCtx: AudioContext | null = null;
let noiseBuffer: AudioBuffer | null = null;
let sfxEnabled = readInitialEnabled();
let sfxVolume: SfxVolume = readInitialVolume();
let lastExplicitAt = 0;
let lastNotifyAt = 0;
const lastByType = new Map<SfxName, number>();

function readInitialEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  const saved = window.localStorage.getItem(STORAGE_ENABLED_KEY);
  return saved === '0' ? false : true;
}

function readInitialVolume(): SfxVolume {
  if (typeof window === 'undefined') return 'normal';
  const saved = window.localStorage.getItem(STORAGE_VOLUME_KEY);
  if (saved === 'subtle' || saved === 'crisp') return saved;
  return 'normal';
}

export function getSfxEnabled(): boolean {
  return sfxEnabled;
}

export function setSfxEnabled(next: boolean): void {
  sfxEnabled = next;
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(STORAGE_ENABLED_KEY, next ? '1' : '0');
  }
}

export function getSfxVolume(): SfxVolume {
  return sfxVolume;
}

export function setSfxVolume(next: SfxVolume): void {
  sfxVolume = next;
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(STORAGE_VOLUME_KEY, next);
  }
}

function getContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!audioCtx) {
    try {
      audioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

/** Cached tiny 180ms white-noise buffer for organic keycap clicks & silky air whooshes */
function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) {
    return noiseBuffer;
  }
  const length = Math.floor(ctx.sampleRate * 0.18);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) {
    data[i] = Math.random() * 2 - 1;
  }
  noiseBuffer = buffer;
  return buffer;
}

function jitter(pct = 0.035): number {
  return 1 + (Math.random() * 2 - 1) * pct;
}

function playTone(
  ctx: AudioContext,
  opts: {
    type: OscillatorType;
    startFreq: number;
    endFreq?: number;
    startTime: number;
    duration: number;
    peakGain: number;
    attack?: number;
    filterFreq?: number;
  }
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = opts.type;

  const t0 = opts.startTime;
  const attack = opts.attack ?? 0.004;
  const end = t0 + opts.duration;

  osc.frequency.setValueAtTime(opts.startFreq, t0);
  if (opts.endFreq && opts.endFreq !== opts.startFreq) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.endFreq), end);
  }

  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.linearRampToValueAtTime(Math.max(0.0002, opts.peakGain), t0 + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, end);

  if (opts.filterFreq) {
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(opts.filterFreq, t0);
    osc.connect(filter);
    filter.connect(gain);
  } else {
    osc.connect(gain);
  }

  gain.connect(ctx.destination);
  osc.start(t0);
  osc.stop(end + 0.012);
}

function playFilteredNoise(
  ctx: AudioContext,
  opts: {
    startFreq: number;
    endFreq: number;
    q: number;
    startTime: number;
    duration: number;
    peakGain: number;
    attack?: number;
  }
): void {
  const src = ctx.createBufferSource();
  src.buffer = getNoiseBuffer(ctx);

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.Q.setValueAtTime(opts.q, opts.startTime);
  filter.frequency.setValueAtTime(opts.startFreq, opts.startTime);
  filter.frequency.exponentialRampToValueAtTime(
    Math.max(40, opts.endFreq),
    opts.startTime + opts.duration
  );

  const gain = ctx.createGain();
  const attack = opts.attack ?? 0.008;
  gain.gain.setValueAtTime(0.0001, opts.startTime);
  gain.gain.linearRampToValueAtTime(opts.peakGain, opts.startTime + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, opts.startTime + opts.duration);

  src.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  src.start(opts.startTime);
  src.stop(opts.startTime + opts.duration + 0.01);
}

export function playSfx(name: SfxName, opts?: { force?: boolean; delegated?: boolean }): void {
  if (!sfxEnabled && !opts?.force) return;
  if (typeof window === 'undefined') return;

  const nowMs = performance.now();
  if (opts?.delegated && nowMs - lastExplicitAt < 85) {
    return;
  }
  if (!opts?.delegated) {
    lastExplicitAt = nowMs;
  }

  const minCooldown = name === 'notify' ? 2400 : name === 'ripple' ? 55 : 32;
  const prev = lastByType.get(name) ?? 0;
  if (nowMs - prev < minCooldown) return;
  if (name === 'notify') {
    if (document.hidden || nowMs - lastNotifyAt < 2400) return;
    lastNotifyAt = nowMs;
  }
  lastByType.set(name, nowMs);

  const ctx = getContext();
  if (!ctx) return;

  const vol = VOLUME_SCALE[sfxVolume];
  const t = ctx.currentTime;
  const j = jitter(0.04);

  switch (name) {
    case 'click': {
      // Mechanical keycap snap: tiny high-pass air transient + warm wooden body
      playFilteredNoise(ctx, {
        startFreq: 2600 * j,
        endFreq: 1400 * j,
        q: 1.8,
        startTime: t,
        duration: 0.012,
        peakGain: 0.036 * vol,
        attack: 0.0015,
      });
      playTone(ctx, {
        type: 'triangle',
        startFreq: 620 * j,
        endFreq: 310 * j,
        startTime: t,
        duration: 0.028,
        peakGain: 0.042 * vol,
        attack: 0.002,
        filterFreq: 1800,
      });
      break;
    }

    case 'water': {
      // Authentic resonant water-droplet "bloop!" with secondary puddle echo
      const base = 360 * j;
      playTone(ctx, {
        type: 'sine',
        startFreq: base,
        endFreq: base * 3.15,
        startTime: t,
        duration: 0.072,
        peakGain: 0.058 * vol,
        attack: 0.004,
      });
      // Delicate shimmering overtone droplet tail
      playTone(ctx, {
        type: 'sine',
        startFreq: base * 2.1,
        endFreq: base * 4.4,
        startTime: t + 0.024,
        duration: 0.068,
        peakGain: 0.024 * vol,
        attack: 0.005,
      });
      break;
    }

    case 'ripple': {
      // Soft puddle surface tap when clicking canvas (lighter, glassy droplet)
      const base = 520 * jitter(0.07);
      playTone(ctx, {
        type: 'sine',
        startFreq: base,
        endFreq: base * 2.15,
        startTime: t,
        duration: 0.052,
        peakGain: 0.026 * vol,
        attack: 0.003,
      });
      break;
    }

    case 'whooshIn': {
      // Silky air swoop when expanding sidebar or opening drawer
      playFilteredNoise(ctx, {
        startFreq: 280,
        endFreq: 1150,
        q: 1.4,
        startTime: t,
        duration: 0.13,
        peakGain: 0.05 * vol,
        attack: 0.018,
      });
      playTone(ctx, {
        type: 'sine',
        startFreq: 290,
        endFreq: 520,
        startTime: t + 0.01,
        duration: 0.095,
        peakGain: 0.026 * vol,
        attack: 0.012,
      });
      break;
    }

    case 'whooshOut': {
      // Silky air tuck when collapsing sidebar
      playFilteredNoise(ctx, {
        startFreq: 1050,
        endFreq: 240,
        q: 1.4,
        startTime: t,
        duration: 0.12,
        peakGain: 0.048 * vol,
        attack: 0.014,
      });
      playTone(ctx, {
        type: 'sine',
        startFreq: 480,
        endFreq: 250,
        startTime: t,
        duration: 0.09,
        peakGain: 0.024 * vol,
        attack: 0.01,
      });
      break;
    }

    case 'toggleOn': {
      // Playful rising bubble-switch ON
      playTone(ctx, {
        type: 'sine',
        startFreq: 420 * j,
        endFreq: 840 * j,
        startTime: t,
        duration: 0.05,
        peakGain: 0.052 * vol,
        attack: 0.003,
      });
      playTone(ctx, {
        type: 'triangle',
        startFreq: 840 * j,
        endFreq: 1120 * j,
        startTime: t + 0.022,
        duration: 0.045,
        peakGain: 0.022 * vol,
        attack: 0.003,
      });
      break;
    }

    case 'toggleOff': {
      // Gentle falling switch OFF
      playTone(ctx, {
        type: 'sine',
        startFreq: 620 * j,
        endFreq: 310 * j,
        startTime: t,
        duration: 0.055,
        peakGain: 0.048 * vol,
        attack: 0.003,
      });
      break;
    }

    case 'pop': {
      // Plucky marimba-bubble pop for Command Palette / Modals
      playTone(ctx, {
        type: 'sine',
        startFreq: 290 * j,
        endFreq: 690 * j,
        startTime: t,
        duration: 0.054,
        peakGain: 0.054 * vol,
        attack: 0.003,
      });
      playTone(ctx, {
        type: 'triangle',
        startFreq: 980 * j,
        endFreq: 1240 * j,
        startTime: t + 0.018,
        duration: 0.04,
        peakGain: 0.018 * vol,
        attack: 0.003,
      });
      break;
    }

    case 'success': {
      // Lush 3-note warm major9 chime (C6 -> E6 -> G6)
      playTone(ctx, {
        type: 'sine',
        startFreq: 1046.5,
        startTime: t,
        duration: 0.14,
        peakGain: 0.046 * vol,
        attack: 0.005,
      });
      playTone(ctx, {
        type: 'sine',
        startFreq: 1318.51,
        startTime: t + 0.048,
        duration: 0.16,
        peakGain: 0.042 * vol,
        attack: 0.005,
      });
      playTone(ctx, {
        type: 'triangle',
        startFreq: 1567.98,
        startTime: t + 0.096,
        duration: 0.22,
        peakGain: 0.038 * vol,
        attack: 0.006,
        filterFreq: 4200,
      });
      break;
    }

    case 'error': {
      // Warm damped marimba descending thud
      playTone(ctx, {
        type: 'triangle',
        startFreq: 235,
        endFreq: 170,
        startTime: t,
        duration: 0.09,
        peakGain: 0.062 * vol,
        attack: 0.004,
        filterFreq: 750,
      });
      playTone(ctx, {
        type: 'triangle',
        startFreq: 185,
        endFreq: 132,
        startTime: t + 0.092,
        duration: 0.115,
        peakGain: 0.058 * vol,
        attack: 0.004,
        filterFreq: 680,
      });
      break;
    }

    case 'notify': {
      // Crystal water-bell ping for live SSE events
      playTone(ctx, {
        type: 'sine',
        startFreq: 880,
        endFreq: 1318.5,
        startTime: t,
        duration: 0.11,
        peakGain: 0.034 * vol,
        attack: 0.004,
      });
      playTone(ctx, {
        type: 'sine',
        startFreq: 1760,
        startTime: t + 0.035,
        duration: 0.13,
        peakGain: 0.016 * vol,
        attack: 0.004,
      });
      break;
    }
  }
}

/**
 * Installs a single lightweight delegated listener on document for universal
 * tactile button/switch feedback with zero per-component overhead.
 */
export function installGlobalSfxListener(): () => void {
  if (typeof document === 'undefined') return () => {};

  const onClick = (e: MouseEvent) => {
    if (!sfxEnabled) return;
    const target = e.target as HTMLElement | null;
    if (!target) return;
    const interactive = target.closest<HTMLElement>(
      'button:not(:disabled), [role="tab"], [role="switch"], [role="menuitem"], [role="menuitemradio"], summary'
    );
    if (!interactive) return;

    const custom = interactive.dataset.sfx;
    if (custom === 'none') return;
    if (
      custom === 'click' ||
      custom === 'water' ||
      custom === 'ripple' ||
      custom === 'whooshIn' ||
      custom === 'whooshOut' ||
      custom === 'toggleOn' ||
      custom === 'toggleOff' ||
      custom === 'pop' ||
      custom === 'success' ||
      custom === 'error' ||
      custom === 'notify'
    ) {
      playSfx(custom, { delegated: true });
      return;
    }

    if (interactive.getAttribute('role') === 'switch') {
      const checked = interactive.getAttribute('aria-checked') === 'true';
      playSfx(checked ? 'toggleOff' : 'toggleOn', { delegated: true });
      return;
    }

    if (interactive.getAttribute('role') === 'tab') {
      playSfx('water', { delegated: true });
      return;
    }

    playSfx('click', { delegated: true });
  };

  document.addEventListener('click', onClick, { passive: true, capture: false });
  return () => {
    document.removeEventListener('click', onClick);
  };
}
