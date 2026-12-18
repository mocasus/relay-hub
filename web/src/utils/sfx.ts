export type SfxName =
  | 'click'
  | 'water'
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

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(t0);
  osc.stop(end + 0.01);
}

export function playSfx(name: SfxName, opts?: { force?: boolean; delegated?: boolean }): void {
  if (!sfxEnabled && !opts?.force) return;
  if (typeof window === 'undefined') return;

  const nowMs = performance.now();
  if (opts?.delegated && nowMs - lastExplicitAt < 80) {
    return;
  }
  if (!opts?.delegated) {
    lastExplicitAt = nowMs;
  }

  const minCooldown = name === 'notify' ? 2400 : 32;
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

  switch (name) {
    case 'click': {
      // Crisp micro-tactile click (Apple/Linear keycap tap)
      playTone(ctx, {
        type: 'triangle',
        startFreq: 720,
        endFreq: 420,
        startTime: t,
        duration: 0.026,
        peakGain: 0.042 * vol,
        attack: 0.002,
      });
      break;
    }

    case 'water': {
      // Liquid-glass water droplet blip for fluid tab/category switches
      playTone(ctx, {
        type: 'sine',
        startFreq: 430,
        endFreq: 980,
        startTime: t,
        duration: 0.062,
        peakGain: 0.052 * vol,
        attack: 0.004,
      });
      playTone(ctx, {
        type: 'sine',
        startFreq: 860,
        endFreq: 1380,
        startTime: t + 0.012,
        duration: 0.045,
        peakGain: 0.02 * vol,
        attack: 0.003,
      });
      break;
    }

    case 'toggleOn': {
      // Rising crisp switch snap
      playTone(ctx, {
        type: 'sine',
        startFreq: 460,
        endFreq: 760,
        startTime: t,
        duration: 0.042,
        peakGain: 0.05 * vol,
        attack: 0.003,
      });
      break;
    }

    case 'toggleOff': {
      // Soft descending switch snap
      playTone(ctx, {
        type: 'sine',
        startFreq: 560,
        endFreq: 330,
        startTime: t,
        duration: 0.044,
        peakGain: 0.045 * vol,
        attack: 0.003,
      });
      break;
    }

    case 'pop': {
      // Soft airy modal / palette pop
      playTone(ctx, {
        type: 'sine',
        startFreq: 320,
        endFreq: 620,
        startTime: t,
        duration: 0.048,
        peakGain: 0.045 * vol,
        attack: 0.003,
      });
      break;
    }

    case 'success': {
      // Warm harmonic 2-note chime (C6 -> G6)
      playTone(ctx, {
        type: 'sine',
        startFreq: 1046.5,
        startTime: t,
        duration: 0.13,
        peakGain: 0.048 * vol,
        attack: 0.005,
      });
      playTone(ctx, {
        type: 'triangle',
        startFreq: 1567.98,
        startTime: t + 0.062,
        duration: 0.17,
        peakGain: 0.042 * vol,
        attack: 0.006,
      });
      break;
    }

    case 'error': {
      // Soft muted double low thud
      playTone(ctx, {
        type: 'triangle',
        startFreq: 210,
        endFreq: 150,
        startTime: t,
        duration: 0.085,
        peakGain: 0.06 * vol,
        attack: 0.004,
      });
      playTone(ctx, {
        type: 'triangle',
        startFreq: 175,
        endFreq: 128,
        startTime: t + 0.09,
        duration: 0.1,
        peakGain: 0.055 * vol,
        attack: 0.004,
      });
      break;
    }

    case 'notify': {
      // Subtle live event droplet ping
      playTone(ctx, {
        type: 'sine',
        startFreq: 880,
        endFreq: 1318.5,
        startTime: t,
        duration: 0.095,
        peakGain: 0.032 * vol,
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
