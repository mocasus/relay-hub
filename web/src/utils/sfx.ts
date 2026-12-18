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
  subtle: 0.58,
  normal: 1.0,
  crisp: 1.5,
};

interface AudioEngine {
  ctx: AudioContext;
  dryBus: GainNode;
  wetBus: GainNode;
  pinkNoise: AudioBuffer;
  impulseClick: AudioBuffer;
}

let engine: AudioEngine | null = null;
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

/** Builds a lush 0.52s stereo warm acoustic room impulse response for convolution reverb */
function createWarmRoomIR(ctx: AudioContext): AudioBuffer {
  const duration = 0.52;
  const length = Math.floor(ctx.sampleRate * duration);
  const ir = ctx.createBuffer(2, length, ctx.sampleRate);

  for (let ch = 0; ch < 2; ch += 1) {
    const data = ir.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < length; i += 1) {
      const t = i / length;
      // Exponential tail with gentle warm low-pass damping so reflections feel wooden & velvety
      const decay = Math.pow(1 - t, 3.2);
      const raw = (Math.random() * 2 - 1) * decay;
      lp = lp * 0.72 + raw * 0.28;
      // Subtle early reflection bloom around 14ms
      const early = i > 350 && i < 900 ? 1.25 : 1;
      data[i] = lp * early * 0.65;
    }
  }
  return ir;
}

/** True pink noise (Paul Kellet filter) — warm & silky, never harsh like white noise */
function createPinkNoiseBuffer(ctx: AudioContext): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * 0.35);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const out = buffer.getChannelData(0);
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;
  for (let i = 0; i < length; i += 1) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.96900 * b2 + white * 0.1538520;
    b3 = 0.86650 * b3 + white * 0.3104856;
    b4 = 0.55000 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.0168980;
    out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
    b6 = white * 0.115926;
  }
  return buffer;
}

/** Ultra-short 8ms acoustic mallet impulse for exciting wooden/ceramic resonators */
function createMalletImpulse(ctx: AudioContext): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * 0.012);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const out = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) {
    const env = Math.sin((i / length) * Math.PI) * Math.pow(1 - i / length, 2.2);
    out[i] = (Math.random() * 2 - 1) * env;
  }
  return buffer;
}

function getEngine(): AudioEngine | null {
  if (typeof window === 'undefined') return null;
  if (!engine) {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    try {
      const ctx = new Ctor();
      const master = ctx.createDynamicsCompressor();
      master.threshold.setValueAtTime(-14, ctx.currentTime);
      master.ratio.setValueAtTime(3.5, ctx.currentTime);
      master.attack.setValueAtTime(0.003, ctx.currentTime);
      master.release.setValueAtTime(0.12, ctx.currentTime);
      master.connect(ctx.destination);

      const dryBus = ctx.createGain();
      dryBus.gain.setValueAtTime(0.92, ctx.currentTime);
      dryBus.connect(master);

      const convolver = ctx.createConvolver();
      convolver.buffer = createWarmRoomIR(ctx);

      const wetBus = ctx.createGain();
      wetBus.gain.setValueAtTime(0.42, ctx.currentTime);
      wetBus.connect(convolver);
      convolver.connect(master);

      engine = {
        ctx,
        dryBus,
        wetBus,
        pinkNoise: createPinkNoiseBuffer(ctx),
        impulseClick: createMalletImpulse(ctx),
      };
    } catch {
      return null;
    }
  }

  if (engine.ctx.state === 'suspended') {
    void engine.ctx.resume().catch(() => {});
  }
  return engine;
}

function jitter(pct = 0.03): number {
  return 1 + (Math.random() * 2 - 1) * pct;
}

/** Sends a node to both dry bus and lush stereo room reverb */
function routeOut(eng: AudioEngine, node: AudioNode, wetSend = 0.35): void {
  node.connect(eng.dryBus);
  if (wetSend > 0) {
    const send = eng.ctx.createGain();
    send.gain.setValueAtTime(wetSend, eng.ctx.currentTime);
    node.connect(send);
    send.connect(eng.wetBus);
  }
}

/** Warm acoustic felt-kalimba / Rhodes voice (fundamental + soft 2nd/3rd harmonic bloom) */
function playAcousticNote(
  eng: AudioEngine,
  opts: {
    freq: number;
    startTime: number;
    duration: number;
    gain: number;
    wet?: number;
    brightness?: number;
  }
): void {
  const { ctx } = eng;
  const t0 = opts.startTime;
  const end = t0 + opts.duration;

  const voiceGain = ctx.createGain();
  voiceGain.gain.setValueAtTime(0.0001, t0);
  voiceGain.gain.linearRampToValueAtTime(opts.gain, t0 + 0.006);
  voiceGain.gain.exponentialRampToValueAtTime(opts.gain * 0.38, t0 + opts.duration * 0.28);
  voiceGain.gain.exponentialRampToValueAtTime(0.0001, end);

  // Warm fundamental sine
  const osc1 = ctx.createOscillator();
  osc1.type = 'sine';
  osc1.frequency.setValueAtTime(opts.freq, t0);
  osc1.connect(voiceGain);

  // Delicate harmonic overtone (gives Rhodes/kalimba bell soul, decays faster than fundamental)
  const osc2 = ctx.createOscillator();
  const overGain = ctx.createGain();
  osc2.type = 'sine';
  osc2.frequency.setValueAtTime(opts.freq * 2.003, t0); // slight warm chorus detune
  const bright = opts.brightness ?? 0.22;
  overGain.gain.setValueAtTime(0.0001, t0);
  overGain.gain.linearRampToValueAtTime(opts.gain * bright, t0 + 0.004);
  overGain.gain.exponentialRampToValueAtTime(0.0001, t0 + opts.duration * 0.45);
  osc2.connect(overGain);
  overGain.connect(voiceGain);

  // Tiny soft felt mallet click at attack
  const mallet = ctx.createBufferSource();
  mallet.buffer = eng.impulseClick;
  const mf = ctx.createBiquadFilter();
  mf.type = 'bandpass';
  mf.frequency.setValueAtTime(Math.min(3400, opts.freq * 2.4), t0);
  mf.Q.setValueAtTime(2.5, t0);
  const mg = ctx.createGain();
  mg.gain.setValueAtTime(opts.gain * 0.35, t0);
  mallet.connect(mf);
  mf.connect(mg);
  mg.connect(voiceGain);

  routeOut(eng, voiceGain, opts.wet ?? 0.55);

  osc1.start(t0);
  osc2.start(t0);
  mallet.start(t0);
  osc1.stop(end + 0.02);
  osc2.stop(end + 0.02);
}

/** Physical Minnaert bubble droplet: tiny splash impact + accelerating upward water chirp in room reverb */
function playMinnaertDrop(
  eng: AudioEngine,
  opts: {
    baseFreq: number;
    peakFreq: number;
    startTime: number;
    duration: number;
    gain: number;
    wet?: number;
  }
): void {
  const { ctx } = eng;
  const t0 = opts.startTime;
  const end = t0 + opts.duration;

  // 1. Microscopic surface impact "plip" (4ms earlier)
  const splash = ctx.createBufferSource();
  splash.buffer = eng.impulseClick;
  const sf = ctx.createBiquadFilter();
  sf.type = 'bandpass';
  sf.frequency.setValueAtTime(2200 * jitter(0.08), t0);
  sf.Q.setValueAtTime(3.2, t0);
  const sg = ctx.createGain();
  sg.gain.setValueAtTime(opts.gain * 0.22, t0);
  splash.connect(sf);
  sf.connect(sg);
  routeOut(eng, sg, 0.3);
  splash.start(t0);

  // 2. Curved accelerating Minnaert bubble pitch glide
  const osc = ctx.createOscillator();
  osc.type = 'sine';
  const tBubble = t0 + 0.005;
  osc.frequency.setValueAtTime(opts.baseFreq, tBubble);
  // Real bubbles curve slowly then accelerate upward rapidly at pinch-off
  osc.frequency.exponentialRampToValueAtTime(
    opts.baseFreq * 1.42,
    tBubble + opts.duration * 0.42
  );
  osc.frequency.exponentialRampToValueAtTime(opts.peakFreq, end);

  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, tBubble);
  g.gain.linearRampToValueAtTime(opts.gain, tBubble + 0.008);
  g.gain.exponentialRampToValueAtTime(opts.gain * 0.55, tBubble + opts.duration * 0.55);
  g.gain.exponentialRampToValueAtTime(0.0001, end);

  osc.connect(g);
  routeOut(eng, g, opts.wet ?? 0.65);

  osc.start(tBubble);
  osc.stop(end + 0.015);
}

/** Resonant ceramic / river-stone tap using parallel high-Q resonators */
function playCeramicTap(eng: AudioEngine, startTime: number, vol: number): void {
  const { ctx } = eng;
  const j = jitter(0.05);

  const freqs = [
    { f: 740 * j, q: 7.5, g: 0.24 * vol },
    { f: 1680 * j, q: 9.0, g: 0.15 * vol },
  ];

  for (const band of freqs) {
    const src = ctx.createBufferSource();
    src.buffer = eng.impulseClick;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(band.f, startTime);
    filter.Q.setValueAtTime(band.q, startTime);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(band.g, startTime);
    src.connect(filter);
    filter.connect(gain);
    routeOut(eng, gain, 0.24);
    src.start(startTime);
  }

  // Tiny warm woody sub body
  const body = ctx.createOscillator();
  const bg = ctx.createGain();
  body.type = 'sine';
  body.frequency.setValueAtTime(240 * j, startTime);
  body.frequency.exponentialRampToValueAtTime(125 * j, startTime + 0.028);
  bg.gain.setValueAtTime(0.0001, startTime);
  bg.gain.linearRampToValueAtTime(0.036 * vol, startTime + 0.002);
  bg.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.032);
  body.connect(bg);
  routeOut(eng, bg, 0.18);
  body.start(startTime);
  body.stop(startTime + 0.038);
}

/** Velvet pink-noise air breath + soft harmonic sigh for sidebar expand/collapse */
function playVelvetWhoosh(eng: AudioEngine, direction: 'in' | 'out', startTime: number, vol: number): void {
  const { ctx } = eng;
  const dur = direction === 'in' ? 0.19 : 0.17;

  const src = ctx.createBufferSource();
  src.buffer = eng.pinkNoise;

  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.Q.setValueAtTime(1.15, startTime);
  filter.frequency.setValueAtTime(direction === 'in' ? 280 : 1120, startTime);
  filter.frequency.exponentialRampToValueAtTime(
    direction === 'in' ? 1180 : 260,
    startTime + dur
  );

  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, startTime);
  g.gain.linearRampToValueAtTime(0.085 * vol, startTime + dur * 0.35);
  g.gain.exponentialRampToValueAtTime(0.0001, startTime + dur);

  src.connect(filter);
  filter.connect(g);
  routeOut(eng, g, 0.5);
  src.start(startTime);
  src.stop(startTime + dur + 0.02);

  // Subtle warm musical pitch breath underneath
  const osc = ctx.createOscillator();
  const og = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(direction === 'in' ? 261.63 : 392.0, startTime);
  osc.frequency.exponentialRampToValueAtTime(
    direction === 'in' ? 392.0 : 261.63,
    startTime + dur * 0.85
  );
  og.gain.setValueAtTime(0.0001, startTime);
  og.gain.linearRampToValueAtTime(0.022 * vol, startTime + dur * 0.3);
  og.gain.exponentialRampToValueAtTime(0.0001, startTime + dur);
  osc.connect(og);
  routeOut(eng, og, 0.65);
  osc.start(startTime);
  osc.stop(startTime + dur + 0.02);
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

  const minCooldown = name === 'notify' ? 2400 : name === 'ripple' ? 65 : 32;
  const prev = lastByType.get(name) ?? 0;
  if (nowMs - prev < minCooldown) return;
  if (name === 'notify') {
    if (document.hidden || nowMs - lastNotifyAt < 2400) return;
    lastNotifyAt = nowMs;
  }
  lastByType.set(name, nowMs);

  const eng = getEngine();
  if (!eng) return;

  const vol = VOLUME_SCALE[sfxVolume];
  const t = eng.ctx.currentTime;

  switch (name) {
    case 'click': {
      playCeramicTap(eng, t, vol);
      break;
    }

    case 'water': {
      // Crystal water droplet into stone basin + delicate higher echo droplet
      const base = 310 * jitter(0.05);
      playMinnaertDrop(eng, {
        baseFreq: base,
        peakFreq: base * 3.1,
        startTime: t,
        duration: 0.088,
        gain: 0.055 * vol,
        wet: 0.72,
      });
      playMinnaertDrop(eng, {
        baseFreq: base * 1.95,
        peakFreq: base * 4.2,
        startTime: t + 0.044,
        duration: 0.065,
        gain: 0.018 * vol,
        wet: 0.85,
      });
      break;
    }

    case 'ripple': {
      // Soft glassy single water drop on canvas puddle tap
      const base = 420 * jitter(0.09);
      playMinnaertDrop(eng, {
        baseFreq: base,
        peakFreq: base * 2.55,
        startTime: t,
        duration: 0.072,
        gain: 0.032 * vol,
        wet: 0.78,
      });
      break;
    }

    case 'whooshIn': {
      playVelvetWhoosh(eng, 'in', t, vol);
      break;
    }

    case 'whooshOut': {
      playVelvetWhoosh(eng, 'out', t, vol);
      break;
    }

    case 'toggleOn': {
      // Warm pentatonic glass-kalimba lift (G5 -> D6)
      playAcousticNote(eng, {
        freq: 783.99 * jitter(0.01),
        startTime: t,
        duration: 0.15,
        gain: 0.04 * vol,
        wet: 0.48,
        brightness: 0.25,
      });
      playAcousticNote(eng, {
        freq: 1174.66 * jitter(0.01),
        startTime: t + 0.038,
        duration: 0.19,
        gain: 0.034 * vol,
        wet: 0.62,
        brightness: 0.2,
      });
      break;
    }

    case 'toggleOff': {
      // Gentle wooden settle (A5 -> E5)
      playAcousticNote(eng, {
        freq: 880 * jitter(0.01),
        startTime: t,
        duration: 0.13,
        gain: 0.034 * vol,
        wet: 0.42,
        brightness: 0.15,
      });
      playAcousticNote(eng, {
        freq: 659.25 * jitter(0.01),
        startTime: t + 0.04,
        duration: 0.17,
        gain: 0.032 * vol,
        wet: 0.5,
        brightness: 0.12,
      });
      break;
    }

    case 'pop': {
      // Soft felt-kalimba harmonic bloom (E5 + B5)
      playAcousticNote(eng, {
        freq: 659.25 * jitter(0.02),
        startTime: t,
        duration: 0.16,
        gain: 0.042 * vol,
        wet: 0.52,
        brightness: 0.22,
      });
      playAcousticNote(eng, {
        freq: 987.77 * jitter(0.02),
        startTime: t + 0.022,
        duration: 0.2,
        gain: 0.026 * vol,
        wet: 0.65,
        brightness: 0.18,
      });
      break;
    }

    case 'success': {
      // Lush Rhodes/kalimba Cmaj9 harmonic shimmer (C5 -> G5 -> D6 -> E6)
      const chord = [
        { freq: 523.25, delay: 0.0, dur: 0.42, g: 0.038 },
        { freq: 783.99, delay: 0.045, dur: 0.44, g: 0.034 },
        { freq: 1174.66, delay: 0.095, dur: 0.48, g: 0.028 },
        { freq: 1318.51, delay: 0.14, dur: 0.54, g: 0.026 },
      ];
      for (const note of chord) {
        playAcousticNote(eng, {
          freq: note.freq,
          startTime: t + note.delay,
          duration: note.dur,
          gain: note.g * vol,
          wet: 0.72,
          brightness: 0.26,
        });
      }
      break;
    }

    case 'error': {
      // Soft damped wooden marimba double knock (D4 -> A3)
      playAcousticNote(eng, {
        freq: 293.66,
        startTime: t,
        duration: 0.16,
        gain: 0.052 * vol,
        wet: 0.35,
        brightness: 0.08,
      });
      playAcousticNote(eng, {
        freq: 220.0,
        startTime: t + 0.095,
        duration: 0.22,
        gain: 0.05 * vol,
        wet: 0.42,
        brightness: 0.06,
      });
      break;
    }

    case 'notify': {
      // Delicate raindrop + crystal chime for live incoming posts
      playMinnaertDrop(eng, {
        baseFreq: 520,
        peakFreq: 1380,
        startTime: t,
        duration: 0.078,
        gain: 0.026 * vol,
        wet: 0.78,
      });
      playAcousticNote(eng, {
        freq: 1318.51,
        startTime: t + 0.045,
        duration: 0.34,
        gain: 0.022 * vol,
        wet: 0.8,
        brightness: 0.22,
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
