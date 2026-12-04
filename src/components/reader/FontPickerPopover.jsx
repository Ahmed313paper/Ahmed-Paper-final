import React, { useMemo, useState } from 'react';
import { Check, Type, X } from 'lucide-react';
import { useI18n } from '../../utils/i18n';
import { getMergedFontsByCategory } from '../../utils/fontVaultEngine';

export default function FontPickerPopover({
  activeFontId,
  customFonts = [],
  onSelectFont,
  onClose,
}) {
  const { t, lang } = useI18n();

  const initialTab = useMemo(() => {
    const enFonts = getMergedFontsByCategory(customFonts, 'en');
    if (enFonts.some((f) => f.id === activeFontId || f.cssFamilyKey === activeFontId)) {
      return 'en';
    }
    return 'ar';
  }, [activeFontId, customFonts]);

  const [tab, setTab] = useState(initialTab);

  const fonts = useMemo(
    () => getMergedFontsByCategory(customFonts, tab),
    [customFonts, tab]
  );

  return (
    <div
      data-testid="font-picker-popover"
      className="fixed inset-x-3 bottom-[118px] sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:w-[360px] z-[58] rounded-2xl bg-[#111114]/96 backdrop-blur-xl border border-white/15 shadow-2xl text-white overflow-hidden animate-in fade-in zoom-in-95 duration-150"
      onClick={(e) => e.stopPropagation()}
    >
      {/* Header */}
      <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-white/10">
        <div className="flex items-center gap-2">
          <Type className="w-4 h-4 text-[var(--accent-crimson)]" />
          <span className="text-xs font-extrabold">{t('fontsPickerTitle')}</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('close')}
          className="p-1 rounded-lg text-white/60 hover:text-white hover:bg-white/10"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* 2 Tabs: Arabic | English */}
      <div className="grid grid-cols-2 gap-1 p-2 border-b border-white/10 bg-black/30">
        <button
          type="button"
          onClick={() => setTab('ar')}
          data-testid="font-picker-tab-ar"
          className={`py-1.5 rounded-xl text-xs font-extrabold transition-all ${
            tab === 'ar'
              ? 'bg-[var(--accent-crimson)] text-white shadow-sm'
              : 'text-white/65 hover:text-white hover:bg-white/5'
          }`}
        >
          {t('fontsPickerTabAr')}
        </button>
        <button
          type="button"
          onClick={() => setTab('en')}
          data-testid="font-picker-tab-en"
          className={`py-1.5 rounded-xl text-xs font-extrabold transition-all ${
            tab === 'en'
              ? 'bg-[var(--accent-crimson)] text-white shadow-sm'
              : 'text-white/65 hover:text-white hover:bg-white/5'
          }`}
        >
          {t('fontsPickerTabEn')}
        </button>
      </div>

      {/* Scrollable Font List */}
      <div className="max-h-[260px] overflow-y-auto p-2 space-y-1.5">
        {fonts.map((font) => {
          const isSelected =
            font.id === activeFontId || font.cssFamilyKey === activeFontId;
          const isArabic = font.category === 'ar';
          const sample = isArabic
            ? font.sampleAr || 'أبجد هوز — ورقة أحمد'
            : font.sampleEn || 'The quick brown fox — 123';
          return (
            <button
              key={font.id}
              type="button"
              data-testid={`font-picker-item-${font.id}`}
              onClick={() => {
                onSelectFont?.(font.id);
                onClose?.();
              }}
              className={`w-full text-start px-3 py-2 rounded-xl border transition-all flex items-center justify-between gap-2 ${
                isSelected
                  ? 'bg-[var(--accent-crimson)]/20 border-[var(--accent-crimson)] text-white'
                  : 'bg-white/[0.03] border-white/10 text-white/90 hover:bg-white/10'
              }`}
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-extrabold truncate">
                    {font.name}
                  </span>
                  {!font.isDefault && (
                    <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-[var(--accent-crimson)]/30 text-rose-200">
                      {lang === 'ar' ? 'مخصّص' : 'Custom'}
                    </span>
                  )}
                </div>
                <div
                  dir={isArabic ? 'rtl' : 'ltr'}
                  style={{ fontFamily: font.cssFamily }}
                  className="text-sm text-white/75 truncate mt-0.5"
                >
                  {sample}
                </div>
              </div>
              {isSelected && (
                <Check className="w-4 h-4 text-[var(--accent-crimson)] shrink-0" />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
