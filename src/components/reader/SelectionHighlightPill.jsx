import React, { useState, useEffect, useRef } from 'react';
import {
  Copy,
  Check,
  MessageSquarePlus,
  X,
  Highlighter,
  Underline,
  Strikethrough,
} from 'lucide-react';
import { ANNOTATION_COLORS } from '../../utils/annotationEngine.js';
import { useI18n } from '../../utils/i18n.js';

export const HIGHLIGHT_COLORS = ANNOTATION_COLORS;

export default function SelectionHighlightPill({
  selection,
  defaultStyle = 'highlight',
  onHighlight,
  onCopy,
  onClose,
}) {
  const { lang, t } = useI18n();
  const [style, setStyle] = useState(defaultStyle);
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteText, setNoteText] = useState('');
  const [noteColor, setNoteColor] = useState('#FACC15');
  const [copied, setCopied] = useState(false);
  const inputRef = useRef(null);

  useEffect(() => {
    setStyle(defaultStyle || 'highlight');
    setNoteOpen(false);
    setNoteText('');
    setCopied(false);
  }, [selection?.text, selection?.pageNumber, defaultStyle]);

  useEffect(() => {
    if (noteOpen && inputRef.current) {
      inputRef.current.focus();
    }
  }, [noteOpen]);

  if (!selection || !selection.anchor) return null;

  const viewportW = typeof window !== 'undefined' ? window.innerWidth : 1024;
  const pillWidth = noteOpen ? 310 : 300;
  const halfW = pillWidth / 2;
  const clampedLeft = Math.max(halfW + 12, Math.min(viewportW - halfW - 12, selection.anchor.x));
  const showBelow = selection.anchor.y < 140;
  const clampedTop = showBelow ? selection.anchor.bottom + 10 : selection.anchor.y - 12;

  const handleCopy = async () => {
    try {
      await navigator.clipboard?.writeText(selection.text);
    } catch {
      // Fallback ignored in restricted contexts
    }
    setCopied(true);
    onCopy?.(selection.text);
    window.setTimeout(() => {
      onClose?.();
    }, 550);
  };

  const handleSaveNote = (e) => {
    e.preventDefault();
    onHighlight?.(noteColor, noteText.trim(), style);
  };

  const STYLES = [
    { id: 'highlight', label: t('editMarkupHighlight'), Icon: Highlighter },
    { id: 'underline', label: t('editMarkupUnderline'), Icon: Underline },
    { id: 'strikethrough', label: t('editMarkupStrike'), Icon: Strikethrough },
  ];

  return (
    <div
      data-reader-floating-ui="true"
      data-testid="selection-highlight-pill"
      style={{
        position: 'fixed',
        left: `${clampedLeft}px`,
        top: `${clampedTop}px`,
        transform: showBelow ? 'translate(-50%, 0)' : 'translate(-50%, -100%)',
        zIndex: 80,
      }}
      onMouseDown={(e) => {
        if (e.target.tagName !== 'INPUT') {
          e.preventDefault();
        }
        e.stopPropagation();
      }}
      onClick={(e) => e.stopPropagation()}
      className="rounded-2xl bg-[#141416]/96 border border-white/15 shadow-[0_14px_40px_rgba(0,0,0,0.68)] backdrop-blur-xl text-white"
    >
      {/* Markup Style Row (Highlight / Underline / Strikethrough) */}
      <div className="flex items-center justify-between gap-1 px-2 pt-1.5 pb-1 border-b border-white/10">
        <div className="flex items-center gap-1">
          {STYLES.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              data-testid={`pill-style-${id}`}
              onClick={() => setStyle(id)}
              title={label}
              className={`h-7 px-2 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 transition-colors ${
                style === id ? 'bg-[#E52521] text-white' : 'text-white/65 hover:text-white hover:bg-white/10'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label={t('close')}
          className="w-7 h-7 rounded-lg flex items-center justify-center text-white/50 hover:text-white hover:bg-white/10"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Swatches + Copy + Quick Note Row */}
      <div className="flex items-center gap-1 px-2 py-1.5">
        {ANNOTATION_COLORS.slice(0, 4).map((swatch) => (
          <button
            key={swatch.id}
            type="button"
            data-testid={`highlight-color-${swatch.id === 'amber' ? 'yellow' : swatch.id === 'emerald' ? 'green' : swatch.id}`}
            onClick={() => {
              if (noteOpen) {
                setNoteColor(swatch.hex);
              } else {
                onHighlight?.(swatch.hex, '', style);
              }
            }}
            aria-label={lang === 'ar' ? swatch.labelAr : swatch.labelEn}
            title={lang === 'ar' ? swatch.labelAr : swatch.labelEn}
            className={`w-8 h-8 rounded-xl flex items-center justify-center transition-transform active:scale-90 hover:bg-white/10 ${
              noteOpen && noteColor === swatch.hex ? 'bg-white/15 ring-1 ring-white/40' : ''
            }`}
          >
            <span
              className="w-4 h-4 rounded-full shadow-inner ring-1 ring-white/30"
              style={{ backgroundColor: swatch.hex }}
            />
          </button>
        ))}

        <div className="w-px h-5 bg-white/15 mx-0.5" />

        <button
          type="button"
          data-testid="highlight-copy-btn"
          onClick={handleCopy}
          aria-label={t('readerHighlightCopy')}
          title={t('readerHighlightCopy')}
          className="w-8 h-8 rounded-xl flex items-center justify-center text-white/85 hover:bg-white/10 transition-colors"
        >
          {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
        </button>

        <button
          type="button"
          data-testid="highlight-note-btn"
          onClick={() => setNoteOpen((v) => !v)}
          aria-label={t('readerHighlightNote')}
          title={t('readerHighlightNote')}
          className={`w-8 h-8 rounded-xl flex items-center justify-center transition-colors ${
            noteOpen ? 'bg-[#E52521] text-white' : 'text-white/85 hover:bg-white/10'
          }`}
        >
          <MessageSquarePlus className="w-4 h-4" />
        </button>
      </div>

      {noteOpen && (
        <form
          onSubmit={handleSaveNote}
          className="px-2.5 pb-2.5 pt-1 border-t border-white/10 flex items-center gap-1.5"
        >
          <input
            ref={inputRef}
            type="text"
            dir="auto"
            value={noteText}
            onChange={(e) => setNoteText(e.target.value)}
            placeholder={t('readerNotePlaceholder')}
            data-testid="highlight-note-input"
            className="flex-1 min-w-0 h-8 rounded-lg bg-white/10 border border-white/15 px-2.5 text-xs text-white placeholder:text-white/45 focus:outline-none focus:border-[#E52521]"
          />
          <button
            type="submit"
            data-testid="highlight-note-save"
            className="h-8 px-2.5 rounded-lg bg-[#E52521] hover:bg-[#C81E1A] text-white text-xs font-bold shrink-0"
          >
            {t('save')}
          </button>
        </form>
      )}
    </div>
  );
}
