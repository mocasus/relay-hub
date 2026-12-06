import { useEffect, type ReactNode } from 'react';
import { X } from 'lucide-react';

interface DrawerProps {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
}

export function Drawer({ open, title, subtitle, onClose, children }: DrawerProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#161614]/35 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="drawer-heading"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex h-full w-full max-w-lg flex-col border-l border-[#DCD7CA] bg-[#F7F5F0] shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-[#DCD7CA] bg-white px-6 py-4">
          <div>
            <h2 id="drawer-heading" className="text-base font-semibold tracking-tight text-[#161614]">
              {title}
            </h2>
            {subtitle && <p className="mt-0.5 text-xs text-[#525048]">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="btn-secondary !min-h-8 !px-2"
            aria-label="Tutup panel"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
      </div>
    </div>
  );
}
