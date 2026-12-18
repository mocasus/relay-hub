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

let activeContainer: HTMLDivElement | null = null;
let rippleEnabledFlag = true;
const MAX_ACTIVE_RIPPLES = 6;

/**
 * Spawns a zero-React-render, 100% GPU-composited concentric water-puddle droplet
 * at viewport coordinates (x, y). Auto-cleans after 660ms.
 */
export function spawnWaterRipple(x: number, y: number, size: 'sm' | 'md' | 'lg' = 'md'): void {
  if (!rippleEnabledFlag || !activeContainer) return;
  if (typeof window === 'undefined') return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  // Keep DOM tiny even under rapid spam clicks
  while (activeContainer.childElementCount >= MAX_ACTIVE_RIPPLES) {
    activeContainer.firstElementChild?.remove();
  }

  const diameter = size === 'lg' ? 126 : size === 'sm' ? 68 : 96;
  const host = document.createElement('span');
  host.className = 'water-drop-host';
  host.style.left = `${x}px`;
  host.style.top = `${y}px`;
  host.style.width = `${diameter}px`;
  host.style.height = `${diameter}px`;

  const ringOuter = document.createElement('span');
  ringOuter.className = 'water-drop-ring water-drop-ring-outer';

  const ringInner = document.createElement('span');
  ringInner.className = 'water-drop-ring water-drop-ring-inner';

  const core = document.createElement('span');
  core.className = 'water-drop-core';

  host.appendChild(ringOuter);
  host.appendChild(ringInner);
  host.appendChild(core);
  activeContainer.appendChild(host);

  window.setTimeout(() => {
    host.remove();
  }, 680);
}

interface WaterRippleLayerProps {
  enabled: boolean;
}

export function WaterRippleLayer({ enabled }: WaterRippleLayerProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    rippleEnabledFlag = enabled;
  }, [enabled]);

  useEffect(() => {
    activeContainer = hostRef.current;
    return () => {
      if (activeContainer === hostRef.current) {
        activeContainer = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!enabled || typeof document === 'undefined') return;

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      const target = e.target as HTMLElement | null;
      if (!target) return;

      // Skip range sliders & text inputs so typing/scrubbing feels completely clean
      if (
        target.closest('input, textarea, select, [contenteditable="true"]')
      ) {
        return;
      }

      const isInteractive = Boolean(
        target.closest('button, a, [role="tab"], [role="switch"], [role="menuitem"], summary')
      );

      spawnWaterRipple(e.clientX, e.clientY, isInteractive ? 'sm' : 'md');

      // When tapping open surface/cards (not a button that already plays click/water),
      // play a delicate puddle surface droplet sound!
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
    <div
      ref={hostRef}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[70] overflow-hidden"
    />,
    document.body
  );
}
