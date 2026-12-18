import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { playSfx } from '../utils/sfx';

const STORAGE_WATER_KEY = 'relayhub-water-ripple';

export function getWaterRippleEnabled(): boolean {
  if (typeof window === 'undefined') return true;
  return window.localStorage.getItem(STORAGE_WATER_KEY) === '0' ? false : true;
}

export function setWaterRippleEnabled(next: boolean): void {
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(STORAGE_WATER_KEY, next ? '1' : '0');
  }
}

interface SplashDrop {
  angle: number;
  speed: number;
  radius: number;
  life: number;
}

interface WaterImpulse {
  x: number;
  y: number;
  startTime: number;
  duration: number;
  maxRadius: number;
  strength: number;
  drops: SplashDrop[];
}

const impulses: WaterImpulse[] = [];
let rippleEnabledFlag = true;
let kickLoop: (() => void) | null = null;

function parseAccentRgb(): [number, number, number] {
  if (typeof window === 'undefined') return [52, 211, 153];
  const raw = getComputedStyle(document.documentElement)
    .getPropertyValue('--signal-live')
    .trim();
  const hex = raw.match(/^#([0-9a-f]{6})$/i);
  if (hex) {
    const n = parseInt(hex[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const rgb = raw.match(/rgba?\((\d+)[,\s]+(\d+)[,\s]+(\d+)/i);
  if (rgb) {
    return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
  }
  return [52, 211, 153];
}

/**
 * Spawns an optical multi-wave water surface ripple with directional specular
 * crescent refraction and micro splash beads on a single HiDPI 2D canvas.
 * Sleeps at 0% CPU when idle.
 */
export function spawnWaterRipple(x: number, y: number, size: 'sm' | 'md' | 'lg' = 'md'): void {
  if (!rippleEnabledFlag || typeof window === 'undefined') return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  if (impulses.length >= 8) impulses.shift();

  const maxRadius = size === 'lg' ? 88 : size === 'sm' ? 46 : 68;
  const duration = size === 'lg' ? 920 : size === 'sm' ? 680 : 820;
  const dropCount = size === 'sm' ? 3 : 5;
  const drops: SplashDrop[] = [];

  for (let i = 0; i < dropCount; i += 1) {
    const baseAngle = (Math.PI * 2 * i) / dropCount + (Math.random() - 0.5) * 0.65;
    drops.push({
      angle: baseAngle,
      speed: (size === 'sm' ? 18 : 28) + Math.random() * 18,
      radius: 1.25 + Math.random() * 1.2,
      life: 0.36 + Math.random() * 0.16,
    });
  }

  impulses.push({
    x,
    y,
    startTime: performance.now(),
    duration,
    maxRadius,
    strength: size === 'sm' ? 0.72 : 1,
    drops,
  });

  kickLoop?.();
}

interface WaterRippleLayerProps {
  enabled: boolean;
}

export function WaterRippleLayer({ enabled }: WaterRippleLayerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    rippleEnabledFlag = enabled;
    if (!enabled) impulses.length = 0;
  }, [enabled]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    function resize() {
      if (!canvas || !ctx) return;
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    resize();
    window.addEventListener('resize', resize, { passive: true });

    function drawFrame(now: number) {
      rafId = 0;
      if (!ctx) return;
      ctx.clearRect(0, 0, width, height);

      if (impulses.length === 0) return;

      const isLight = !document.documentElement.classList.contains('dark');
      const [ar, ag, ab] = parseAccentRgb();
      const specColor = isLight ? '255,255,255' : '240,253,250';
      const troughColor = isLight ? '15,23,42' : '0,0,0';

      for (let i = impulses.length - 1; i >= 0; i -= 1) {
        const imp = impulses[i];
        const t = (now - imp.startTime) / imp.duration;
        if (t >= 1) {
          impulses.splice(i, 1);
          continue;
        }

        // 1. Soft center caustic bloom (first 32% of life)
        if (t < 0.34) {
          const ct = t / 0.34;
          const easeC = 1 - Math.pow(1 - ct, 3);
          const alphaC = (1 - ct) * (1 - ct) * 0.24 * imp.strength;
          const rC = 5 + easeC * (imp.maxRadius * 0.32);
          const grad = ctx.createRadialGradient(imp.x, imp.y, 0, imp.x, imp.y, rC);
          grad.addColorStop(0, `rgba(${specColor}, ${alphaC * 1.2})`);
          grad.addColorStop(0.55, `rgba(${ar},${ag},${ab}, ${alphaC * 0.7})`);
          grad.addColorStop(1, `rgba(${ar},${ag},${ab}, 0)`);
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(imp.x, imp.y, rC, 0, Math.PI * 2);
          ctx.fill();
        }

        // 2. Three phase-shifted dispersive capillary-gravity water waves
        const waves = [
          { delay: 0, speed: 1.0, width: 2.2, weight: 0.95 },
          { delay: 0.12, speed: 0.82, width: 1.5, weight: 0.68 },
          { delay: 0.25, speed: 0.62, width: 1.0, weight: 0.44 },
        ];

        for (const w of waves) {
          if (t < w.delay) continue;
          const wt = Math.min(1, (t - w.delay) / (1 - w.delay));
          // Water wave radial deceleration: r ~ 1 - (1 - t)^2.7
          const ease = 1 - Math.pow(1 - wt, 2.7);
          const radius = 4 + ease * imp.maxRadius * w.speed;
          const fade = Math.pow(1 - wt, 1.85) * w.weight * imp.strength;
          if (fade < 0.008) continue;

          // Subtle refractive trough shadow on bottom-right edge (3D liquid depth)
          ctx.save();
          ctx.beginPath();
          ctx.arc(imp.x + 0.8, imp.y + 1.1, radius, 0.15 * Math.PI, 0.95 * Math.PI);
          ctx.strokeStyle = `rgba(${troughColor}, ${fade * (isLight ? 0.16 : 0.32)})`;
          ctx.lineWidth = w.width * 1.15;
          ctx.lineCap = 'round';
          ctx.stroke();
          ctx.restore();

          // Main translucent tinted liquid ring
          ctx.save();
          ctx.beginPath();
          ctx.arc(imp.x, imp.y, radius, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(${ar},${ag},${ab}, ${fade * (isLight ? 0.36 : 0.42)})`;
          ctx.lineWidth = w.width;
          ctx.stroke();
          ctx.restore();

          // Directional overhead specular crescent (top-left glass sheen)
          ctx.save();
          ctx.beginPath();
          ctx.arc(imp.x - 0.5, imp.y - 0.6, radius, 1.08 * Math.PI, 1.82 * Math.PI);
          ctx.strokeStyle = `rgba(${specColor}, ${fade * (isLight ? 0.65 : 0.58)})`;
          ctx.lineWidth = Math.max(0.85, w.width * 0.78);
          ctx.lineCap = 'round';
          ctx.stroke();
          ctx.restore();

          // Subtle opposite secondary caustic glint
          ctx.save();
          ctx.beginPath();
          ctx.arc(imp.x, imp.y, radius, 0.18 * Math.PI, 0.42 * Math.PI);
          ctx.strokeStyle = `rgba(${specColor}, ${fade * 0.32})`;
          ctx.lineWidth = Math.max(0.7, w.width * 0.55);
          ctx.lineCap = 'round';
          ctx.stroke();
          ctx.restore();
        }

        // 3. Delicate micro splash droplets arcing outward from impact
        for (const d of imp.drops) {
          if (t >= d.life) continue;
          const dt = t / d.life;
          const dist = Math.sin(dt * Math.PI * 0.5) * d.speed;
          const lift = -Math.sin(dt * Math.PI) * 7; // gentle upward arc
          const dx = imp.x + Math.cos(d.angle) * dist;
          const dy = imp.y + Math.sin(d.angle) * dist + lift;
          const dAlpha = (1 - dt) * 0.62 * imp.strength;
          const dr = d.radius * (1 - dt * 0.55);

          ctx.fillStyle = `rgba(${specColor}, ${dAlpha})`;
          ctx.beginPath();
          ctx.arc(dx, dy, dr, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      if (impulses.length > 0) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    }

    kickLoop = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    return () => {
      kickLoop = null;
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, []);

  useEffect(() => {
    if (!enabled || typeof document === 'undefined') return;

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.closest('input, textarea, select, [contenteditable="true"]')) return;

      const isInteractive = Boolean(
        target.closest('button, a, [role="tab"], [role="switch"], [role="menuitem"], summary')
      );

      spawnWaterRipple(e.clientX, e.clientY, isInteractive ? 'sm' : 'md');

      if (!isInteractive) {
        playSfx('ripple', { delegated: true });
      }
    };

    document.addEventListener('pointerdown', onPointerDown, { passive: true });
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [enabled]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[70]"
    />,
    document.body
  );
}
