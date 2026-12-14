import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { ReducedMotionConfig, useShouldReduceMotion } from '@animate-ui/react/utils/motion';
import { X } from 'lucide-react';

interface DrawerProps {
  open: boolean;
  title: string;
  subtitle?: string;
  wide?: boolean;
  onClose: () => void;
  children: ReactNode;
}

const EASE_DRAWER: [number, number, number, number] = [0.32, 0.72, 0, 1];
const EASE_OUT: [number, number, number, number] = [0.23, 1, 0.32, 1];

function DrawerInner({ open, title, subtitle, wide = false, onClose, children }: DrawerProps) {
  const reduce = useShouldReduceMotion();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    panelRef.current?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
      previouslyFocused?.focus?.();
    };
  }, [open]);

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          key="drawer-backdrop"
          initial={{ backgroundColor: 'rgb(0 0 0 / 0)', backdropFilter: 'blur(0px)' }}
          animate={{ backgroundColor: 'rgb(0 0 0 / 0.68)', backdropFilter: 'blur(4px)' }}
          exit={{ backgroundColor: 'rgb(0 0 0 / 0)', backdropFilter: 'blur(0px)' }}
          transition={{ duration: 0.22, ease: EASE_OUT }}
          className="fixed inset-0 z-50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-labelledby="drawer-heading"
          onClick={(e) => {
            if (e.target === e.currentTarget) onCloseRef.current();
          }}
        >
          <motion.div
            key="drawer-panel"
            ref={panelRef}
            tabIndex={-1}
            initial={{
              opacity: reduce ? 0 : 1,
              transform: reduce ? 'translateX(0%)' : 'translateX(100%)',
            }}
            animate={{
              opacity: 1,
              transform: 'translateX(0%)',
              transition: { duration: reduce ? 0.14 : 0.3, ease: EASE_DRAWER },
            }}
            exit={{
              opacity: reduce ? 0 : 1,
              transform: reduce ? 'translateX(0%)' : 'translateX(100%)',
              transition: { duration: reduce ? 0.12 : 0.2, ease: EASE_OUT },
            }}
            className={`flex h-dvh w-full flex-col border-l border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-[-20px_0_60px_rgba(0,0,0,0.45)] outline-none ${
              wide ? 'max-w-2xl' : 'max-w-lg'
            }`}
          >
            <div className="flex items-start justify-between gap-4 border-b border-[var(--border-hairline)] px-6 py-4">
              <div className="min-w-0">
                <h2 id="drawer-heading" className="text-base font-semibold text-[var(--fg-primary)]">
                  {title}
                </h2>
                {subtitle && <p className="mt-0.5 text-xs text-[var(--fg-secondary)]">{subtitle}</p>}
              </div>
              <button
                type="button"
                onClick={onClose}
                className="btn-ghost !min-h-8 !px-2"
                aria-label="Tutup panel"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}

export function Drawer(props: DrawerProps) {
  return (
    <ReducedMotionConfig>
      <DrawerInner {...props} />
    </ReducedMotionConfig>
  );
}
