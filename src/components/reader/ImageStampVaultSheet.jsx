import React, { useEffect, useRef, useState } from 'react';
import { X, ImagePlus, Stamp, Upload, Trash2, CheckCircle2 } from 'lucide-react';
import { useI18n } from '../../utils/i18n.js';
import {
  listSavedStamps,
  saveStampToVault,
  deleteSavedStamp,
} from '../../utils/fileVault.js';
import { BUILTIN_STAMPS } from '../../utils/annotationEngine.js';

function readImageFileWithMetrics(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const img = new Image();
      img.onload = () => {
        const w = img.naturalWidth || 400;
        const h = img.naturalHeight || 300;
        resolve({
          dataUrl,
          aspectRatio: Number((w / Math.max(1, h)).toFixed(3)),
          width: w,
          height: h,
        });
      };
      img.onerror = () => resolve({ dataUrl, aspectRatio: 1.4, width: 400, height: 285 });
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}

export function ImageStampVaultSheet({
  isOpen,
  onClose,
  onInsertImage,
  onInsertStamp,
  onToast,
}) {
  const { t } = useI18n();
  const [activeTab, setActiveTab] = useState('image'); // 'image' | 'vault'
  const [stamps, setStamps] = useState([]);
  const [loading, setLoading] = useState(false);
  const [stampLabel, setStampLabel] = useState('');
  const imageInputRef = useRef(null);
  const stampInputRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return;
    setActiveTab('image');
    setLoading(true);
    listSavedStamps()
      .then((rows) => setStamps(rows))
      .catch(() => setStamps([]))
      .finally(() => setLoading(false));
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleDirectImageChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const meta = await readImageFileWithMetrics(file);
      onInsertImage?.({
        dataUrl: meta.dataUrl,
        aspectRatio: meta.aspectRatio,
        label: file.name,
      });
      onClose();
    } catch {
      onToast?.(t('readerErrorDoc'));
    }
  };

  const handleSaveNewStampChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const meta = await readImageFileWithMetrics(file);
      const cleanLabel =
        stampLabel.trim() || file.name.replace(/\.[^/.]+$/, '').slice(0, 32) || 'Stamp';
      const saved = await saveStampToVault({
        label: cleanLabel,
        dataUrl: meta.dataUrl,
        aspectRatio: meta.aspectRatio,
      });
      setStamps((prev) => [saved, ...prev]);
      setStampLabel('');
      onToast?.(t('stampsSavedToast'));
    } catch {
      onToast?.(t('readerErrorDoc'));
    }
  };

  const handleDeleteStamp = async (e, id) => {
    e.stopPropagation();
    await deleteSavedStamp(id);
    setStamps((prev) => prev.filter((item) => item.id !== id));
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      data-testid="image-stamp-vault-sheet"
      className="fixed inset-0 z-[75] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-sheet-up select-none w-full sm:max-w-lg max-h-[88vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border-t sm:border border-[#27272A] bg-[#0D0D0F] text-white p-5 pb-[calc(28px+env(safe-area-inset-bottom))] sm:p-6 shadow-2xl space-y-4"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-extrabold text-white flex items-center gap-2">
              <Stamp className="w-4 h-4 text-[#E52521] shrink-0" />
              <span className="truncate">{t('stampsVaultTitle')}</span>
            </h2>
            <p className="text-xs text-[#A1A1AA] mt-0.5 leading-relaxed">
              {t('stampsVaultSubtitle')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            data-testid="stamps-vault-close"
            className="w-9 h-9 rounded-xl border border-[#27272A] text-[#A1A1AA] hover:text-white inline-flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 2-Tab Switcher */}
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-[#141416] border border-[#27272A]">
          <button
            type="button"
            onClick={() => setActiveTab('image')}
            data-testid="stamps-tab-image"
            className={`inline-flex items-center justify-center gap-2 py-2 px-3 rounded-xl text-xs font-extrabold transition-colors ${
              activeTab === 'image'
                ? 'bg-[#E52521] text-white'
                : 'text-[#A1A1AA] hover:text-white'
            }`}
          >
            <ImagePlus className="w-4 h-4" />
            <span>{t('stampsTabInsertImage')}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('vault')}
            data-testid="stamps-tab-vault"
            className={`inline-flex items-center justify-center gap-2 py-2 px-3 rounded-xl text-xs font-extrabold transition-colors ${
              activeTab === 'vault'
                ? 'bg-[#E52521] text-white'
                : 'text-[#A1A1AA] hover:text-white'
            }`}
          >
            <Stamp className="w-4 h-4" />
            <span>{t('stampsTabVault')}</span>
          </button>
        </div>

        {/* Hidden File Inputs */}
        <input
          ref={imageInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          data-testid="stamps-direct-image-input"
          onChange={handleDirectImageChange}
        />
        <input
          ref={stampInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          data-testid="stamps-save-vault-input"
          onChange={handleSaveNewStampChange}
        />

        {activeTab === 'image' ? (
          <div className="space-y-3">
            <button
              type="button"
              onClick={() => imageInputRef.current?.click()}
              data-testid="stamps-upload-image-btn"
              className="w-full rounded-2xl border-2 border-dashed border-[#E52521]/50 hover:border-[#E52521] bg-[#141416] p-6 text-center transition-colors flex flex-col items-center gap-2.5"
            >
              <div className="w-12 h-12 rounded-2xl bg-[#E52521]/15 text-[#E52521] flex items-center justify-center">
                <Upload className="w-6 h-6" />
              </div>
              <span className="text-sm font-extrabold text-white">
                {t('stampsUploadImageBtn')}
              </span>
              <span className="text-xs text-[#A1A1AA] max-w-xs leading-relaxed">
                {t('stampsUploadImageDesc')}
              </span>
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Built-in Vector/Badge Stamps */}
            <div className="space-y-2">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#A1A1AA]">
                {t('stampsBuiltinHeading')}
              </h3>
              <div className="grid grid-cols-2 gap-2">
                {BUILTIN_STAMPS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    data-testid={`builtin-stamp-${preset.id}`}
                    onClick={() => {
                      onInsertStamp?.({
                        stampPresetId: preset.id,
                        labelAr: preset.labelAr,
                        labelEn: preset.labelEn,
                        color: preset.color,
                        aspectRatio: 2.5,
                      });
                      onClose();
                    }}
                    className="group p-2.5 rounded-2xl border border-[#27272A] hover:border-[#E52521] bg-[#141416] transition-colors flex flex-col items-center justify-center gap-0.5"
                  >
                    <div
                      className="w-full py-1.5 px-2 rounded-lg border-2 text-center"
                      style={{
                        borderColor: preset.color,
                        color: preset.color,
                        backgroundColor: `${preset.color}14`,
                      }}
                    >
                      <div className="text-xs font-extrabold leading-tight">{preset.labelAr}</div>
                      <div className="text-[9px] font-extrabold tracking-widest uppercase leading-tight opacity-90">
                        {preset.labelEn}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* Save New Custom Logo/Seal to Vault */}
            <div className="rounded-2xl border border-[#27272A] bg-[#141416] p-3.5 space-y-2.5">
              <div className="text-xs font-extrabold text-white flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#E52521]" />
                <span>{t('stampsSaveNewTitle')}</span>
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={stampLabel}
                  onChange={(e) => setStampLabel(e.target.value)}
                  placeholder={t('stampsLabelPlaceholder')}
                  data-testid="stamps-label-input"
                  className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-[#27272A] bg-[#0D0D0F] text-xs text-white placeholder:text-[#71717A] focus:outline-none focus:border-[#E52521]"
                />
                <button
                  type="button"
                  onClick={() => stampInputRef.current?.click()}
                  data-testid="stamps-save-vault-btn"
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#E52521] hover:bg-[#C81E1A] text-white text-xs font-extrabold transition-colors shrink-0"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{t('stampsSaveBtn')}</span>
                </button>
              </div>
            </div>

            {/* Saved Custom Stamps Grid */}
            <div className="space-y-2">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#A1A1AA]">
                {t('stampsSavedHeading')} ({stamps.length})
              </h3>
              {loading ? (
                <div className="py-5 text-center text-xs text-[#71717A]">{t('processing')}</div>
              ) : stamps.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#27272A] bg-[#141416]/50 p-4 text-center text-xs text-[#A1A1AA]">
                  {t('stampsEmptyVault')}
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {stamps.map((item) => (
                    <div
                      key={item.id}
                      role="button"
                      tabIndex={0}
                      data-testid={`saved-stamp-card-${item.id}`}
                      onClick={() => {
                        onInsertImage?.({
                          dataUrl: item.dataUrl,
                          aspectRatio: item.aspectRatio || 1.4,
                          label: item.label,
                          isStamp: true,
                        });
                        onClose();
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onInsertImage?.({
                            dataUrl: item.dataUrl,
                            aspectRatio: item.aspectRatio || 1.4,
                            label: item.label,
                            isStamp: true,
                          });
                          onClose();
                        }
                      }}
                      className="group relative rounded-2xl border border-[#27272A] hover:border-[#E52521] bg-[#141416] p-2.5 flex flex-col items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <div className="w-full h-16 rounded-xl bg-white/95 flex items-center justify-center p-1.5 overflow-hidden">
                        <img
                          src={item.dataUrl}
                          alt={item.label}
                          className="max-w-full max-h-full object-contain"
                        />
                      </div>
                      <span className="w-full text-[11px] font-bold text-[#E4E4E7] truncate text-center">
                        {item.label}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => handleDeleteStamp(e, item.id)}
                        aria-label={t('editDelete')}
                        data-testid={`saved-stamp-delete-${item.id}`}
                        className="absolute top-1.5 end-1.5 w-6 h-6 rounded-lg bg-black/80 text-[#A1A1AA] hover:text-[#E52521] inline-flex items-center justify-center opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default ImageStampVaultSheet;
