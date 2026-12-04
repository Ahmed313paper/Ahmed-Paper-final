import React, { useMemo, useRef } from 'react';
import {
  ClipboardPaste,
  Image as ImageIcon,
  PenTool,
  Shapes,
  StickyNote,
  Type,
} from 'lucide-react';
import { useI18n } from '../../utils/i18n';

export default function PageContextMenu({
  clientX = 160,
  clientY = 200,
  canPaste = false,
  onSelectAction,
  onClose,
}) {
  const { t } = useI18n();
  const openedAtRef = useRef(performance.now());

  const items = useMemo(() => {
    const base = [
      { id: 'text', label: t('ctxInsertText'), Icon: Type },
      { id: 'image', label: t('ctxInsertImage'), Icon: ImageIcon },
      { id: 'draw', label: t('ctxDrawShape'), Icon: Shapes },
      { id: 'note', label: t('ctxInsertNote'), Icon: StickyNote },
      { id: 'signature', label: t('ctxInsertSignature'), Icon: PenTool },
    ];
    if (canPaste) {
      base.push({ id: 'paste', label: t('ctxPaste'), Icon: ClipboardPaste, accent: true });
    }
    return base;
  }, [canPaste, t]);

  const positionStyle = useMemo(() => {
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
    const menuW = Math.min(vw - 24, items.length >= 6 ? 336 : 290);
    const menuH = 92;
    const left = Math.max(12, Math.min(vw - menuW - 12, clientX - menuW / 2));
    const preferAbove = clientY > menuH + 80;
    const top = preferAbove
      ? Math.max(64, clientY - menuH - 12)
      : Math.min(vh - menuH - 20, clientY + 14);
    return {
      left: `${Math.round(left)}px`,
      top: `${Math.round(top)}px`,
      width: `${Math.round(menuW)}px`,
    };
  }, [clientX, clientY, items.length]);

  return (
    <div
      className="fixed inset-0 z-[65]"
      onPointerDown={() => {
        if (performance.now() - openedAtRef.current < 350) return;
        onClose?.();
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <div
        data-testid="page-context-menu"
        style={positionStyle}
        onPointerDown={(e) => e.stopPropagation()}
        className="fixed rounded-2xl bg-[#111114]/95 backdrop-blur-xl border border-white/15 shadow-2xl p-1.5 text-white animate-in fade-in zoom-in-95 duration-120"
      >
        <div
          className={`grid gap-1 ${
            items.length >= 6 ? 'grid-cols-3 sm:grid-cols-6' : 'grid-cols-5'
          }`}
        >
          {items.map(({ id, label, Icon, accent }) => (
            <button
              key={id}
              type="button"
              data-testid={`ctx-btn-${id}`}
              onClick={() => onSelectAction?.(id)}
              className={`flex flex-col items-center justify-center gap-1 py-2 px-1.5 rounded-xl text-[11px] font-extrabold transition-all active:scale-95 ${
                accent
                  ? 'bg-[var(--accent-crimson)]/25 text-rose-200 border border-[var(--accent-crimson)]/50 hover:bg-[var(--accent-crimson)]/35'
                  : 'text-white/90 hover:bg-white/12'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate max-w-full leading-tight">{label}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
