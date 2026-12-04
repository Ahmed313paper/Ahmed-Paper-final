import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  ListTree,
  Bookmark,
  RotateCw,
  ScrollText,
  FileText,
  Download,
  Trash2,
  Check,
  Pencil,
  Plus,
} from 'lucide-react';
import { normalizeBookmarkList, normalizeReaderTone } from '../../utils/fileVault.js';
import { useI18n } from '../../utils/i18n.js';

export function ReaderOutlineDrawer({
  open,
  initialTab = 'outline',
  pdfDoc,
  pageCount,
  currentPage,
  bookmarks = [],
  onSelectPage,
  onUpsertBookmark,
  onRemoveBookmark,
  onClose,
}) {
  const { t, lang } = useI18n();
  const isEn = lang === 'en';
  const [tab, setTab] = useState(initialTab === 'bookmarks' ? 'bookmarks' : 'outline');
  const [outlineItems, setOutlineItems] = useState([]);
  const [loadingOutline, setLoadingOutline] = useState(false);

  const normalizedBookmarks = useMemo(() => normalizeBookmarkList(bookmarks), [bookmarks]);
  const existingCurrentBookmark = useMemo(
    () => normalizedBookmarks.find((b) => b.pageNumber === currentPage) || null,
    [normalizedBookmarks, currentPage]
  );

  const [editingPage, setEditingPage] = useState(null);
  const [draftLabel, setDraftLabel] = useState('');
  const labelInputRef = useRef(null);

  useEffect(() => {
    if (open) {
      setTab(initialTab === 'bookmarks' ? 'bookmarks' : 'outline');
      setEditingPage(null);
      setDraftLabel(existingCurrentBookmark?.label || '');
    }
  }, [open, initialTab, currentPage, existingCurrentBookmark?.label]);

  useEffect(() => {
    if (!open || !pdfDoc) return undefined;
    let cancelled = false;

    const loadOutline = async () => {
      setLoadingOutline(true);
      try {
        const raw = await pdfDoc.getOutline();
        if (cancelled) return;
        const flattened = [];

        const walk = async (nodes, depth = 0) => {
          if (!Array.isArray(nodes)) return;
          for (const node of nodes) {
            let pageNum = null;
            try {
              let dest = node.dest;
              if (typeof dest === 'string') {
                dest = await pdfDoc.getDestination(dest);
              }
              if (Array.isArray(dest) && dest[0]) {
                const ref = dest[0];
                const idx = typeof ref === 'number' ? ref : await pdfDoc.getPageIndex(ref);
                pageNum = idx + 1;
              }
            } catch {
              pageNum = null;
            }
            flattened.push({
              title: node.title || (isEn ? 'Section' : 'قسم'),
              pageNumber: pageNum,
              depth,
            });
            if (node.items && node.items.length > 0 && depth < 3) {
              await walk(node.items, depth + 1);
            }
          }
        };

        await walk(raw || []);
        if (!cancelled) setOutlineItems(flattened);
      } catch {
        if (!cancelled) setOutlineItems([]);
      } finally {
        if (!cancelled) setLoadingOutline(false);
      }
    };

    loadOutline();
    return () => {
      cancelled = true;
    };
  }, [open, pdfDoc, isEn]);

  if (!open) return null;

  const targetPage = editingPage ?? currentPage;
  const targetExisting = normalizedBookmarks.find((b) => b.pageNumber === targetPage) || null;

  const handleSaveBookmark = (e) => {
    e.preventDefault();
    const clampedPage = Math.max(1, Math.min(Math.max(1, pageCount || 1), Number(targetPage) || 1));
    onUpsertBookmark?.({
      pageNumber: clampedPage,
      label: draftLabel.trim(),
    });
    setEditingPage(null);
    setDraftLabel('');
  };

  const startEditBookmark = (bm) => {
    setEditingPage(bm.pageNumber);
    setDraftLabel(bm.label || '');
    window.setTimeout(() => labelInputRef.current?.focus?.(), 40);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      data-reader-floating-ui="true"
      data-testid="reader-outline-drawer"
      className="fixed inset-0 z-[72] flex items-end sm:items-stretch sm:justify-end bg-black/70 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:w-[400px] sm:max-w-[92vw] max-h-[85vh] sm:max-h-full sm:h-full rounded-t-3xl sm:rounded-none sm:border-s border-t sm:border-t-0 border-white/12 bg-[#111114] text-white shadow-2xl flex flex-col overflow-hidden"
      >
        <div className="w-10 h-1 rounded-full bg-white/20 mx-auto mt-2.5 sm:hidden shrink-0" />

        {/* 2-Tab Slide-Over Header: الفهرس | العلامات المرجعية */}
        <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-white/[0.06] flex-1">
            {[
              { id: 'outline', label: t('readerDrawerTocTab'), Icon: ListTree, count: outlineItems.length },
              {
                id: 'bookmarks',
                label: t('readerDrawerBookmarksTab'),
                Icon: Bookmark,
                count: normalizedBookmarks.length,
              },
            ].map(({ id, label, Icon, count }) => (
              <button
                key={id}
                type="button"
                data-testid={`drawer-tab-${id}`}
                onClick={() => setTab(id)}
                className={`h-9 rounded-lg text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors ${
                  tab === id ? 'bg-[#E52521] text-white shadow-sm' : 'text-white/65 hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{label}</span>
                {count > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono leading-none ${
                      tab === id ? 'bg-black/25 text-white' : 'bg-white/10 text-white/75'
                    }`}
                  >
                    {count}
                  </span>
                )}
              </button>
            ))}
          </div>
          <button
            type="button"
            data-testid="reader-outline-drawer-close"
            onClick={onClose}
            aria-label={t('close')}
            className="w-9 h-9 rounded-xl bg-white/[0.06] hover:bg-white/12 flex items-center justify-center text-white/75 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto p-4 pb-[calc(18px+env(safe-area-inset-bottom))]">
          {tab === 'outline' && (
            loadingOutline ? (
              <p className="text-center text-xs text-white/55 py-12">{t('readerLoadingDoc')}</p>
            ) : outlineItems.length === 0 ? (
              <div
                data-testid="reader-outline-empty"
                className="text-center py-14 px-4 space-y-2.5"
              >
                <div className="w-12 h-12 rounded-2xl bg-white/[0.05] border border-white/10 mx-auto flex items-center justify-center text-white/40">
                  <ListTree className="w-6 h-6" />
                </div>
                <p className="text-sm font-bold text-white/80">{t('readerNoOutline')}</p>
                <button
                  type="button"
                  onClick={() => setTab('bookmarks')}
                  className="mt-2 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/[0.07] hover:bg-white/12 text-xs font-bold text-white/90 transition-colors"
                >
                  <Bookmark className="w-3.5 h-3.5 text-[#E52521]" />
                  <span>{t('readerBookmarkAddTitle')}</span>
                </button>
              </div>
            ) : (
              <div className="space-y-1">
                {outlineItems.map((item, idx) => (
                  <button
                    key={`${item.title}-${idx}`}
                    type="button"
                    disabled={!item.pageNumber}
                    onClick={() => {
                      if (item.pageNumber) {
                        onSelectPage(item.pageNumber);
                        onClose();
                      }
                    }}
                    style={{ paddingInlineStart: `${12 + item.depth * 14}px` }}
                    className="w-full pe-3 py-2.5 rounded-xl hover:bg-white/[0.07] flex items-center justify-between gap-2 text-start disabled:opacity-45 transition-colors"
                  >
                    <span className="text-xs font-bold text-white/90 truncate">{item.title}</span>
                    {item.pageNumber && (
                      <span className="px-2 py-0.5 rounded-md bg-white/[0.06] text-[11px] font-mono text-white/70 shrink-0 tabular-nums">
                        {item.pageNumber}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )
          )}

          {tab === 'bookmarks' && (
            <div className="space-y-4">
              {/* Quick Add / Edit Custom Labeled Bookmark Card */}
              <form
                onSubmit={handleSaveBookmark}
                data-testid="reader-bookmark-form"
                className="rounded-2xl bg-white/[0.04] border border-white/12 p-3.5 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Bookmark className="w-4 h-4 text-[#E52521] fill-current shrink-0" />
                    <span className="text-xs font-extrabold text-white truncate">
                      {editingPage !== null
                        ? t('readerBookmarkUpdateBtn')
                        : t('readerBookmarkAddTitle')}
                    </span>
                  </div>
                  <span
                    dir="ltr"
                    className="px-2 py-0.5 rounded-lg bg-[#E52521]/20 border border-[#E52521]/40 text-[11px] font-mono font-extrabold text-[#FCA5A5] shrink-0"
                  >
                    {isEn ? `p. ${targetPage}` : `ص ${targetPage}`}
                  </span>
                </div>

                <input
                  ref={labelInputRef}
                  type="text"
                  value={draftLabel}
                  onChange={(e) => setDraftLabel(e.target.value)}
                  maxLength={140}
                  placeholder={t('readerBookmarkLabelPlaceholder')}
                  data-testid="reader-bookmark-label-input"
                  className="w-full h-10 rounded-xl bg-black/50 border border-white/15 px-3 text-xs font-semibold text-white placeholder:text-white/40 focus:outline-none focus:ring-2 focus:ring-[#E52521]"
                />

                <div className="flex items-center justify-end gap-2">
                  {editingPage !== null && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingPage(null);
                        setDraftLabel(existingCurrentBookmark?.label || '');
                      }}
                      className="px-3 py-2 rounded-xl bg-white/[0.06] hover:bg-white/12 text-xs font-bold text-white/75"
                    >
                      {t('cancel')}
                    </button>
                  )}
                  <button
                    type="submit"
                    data-testid="reader-bookmark-save-btn"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#E52521] hover:bg-[#C81E1A] text-white text-xs font-extrabold shadow-sm transition-colors"
                  >
                    {targetExisting ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                    <span>
                      {targetExisting ? t('readerBookmarkUpdateBtn') : t('readerBookmarkSaveBtn')}
                    </span>
                  </button>
                </div>
              </form>

              {/* Saved Bookmarks List */}
              {normalizedBookmarks.length === 0 ? (
                <div className="text-center py-10 px-4 space-y-2">
                  <Bookmark className="w-7 h-7 text-white/25 mx-auto" />
                  <p className="text-sm font-bold text-white/75">{t('readerNoBookmarks')}</p>
                  <p className="text-xs text-white/45 leading-relaxed">
                    {t('readerBookmarkEmptySub')}
                  </p>
                </div>
              ) : (
                <div className="space-y-2" data-testid="reader-bookmarks-list">
                  {normalizedBookmarks.map((bm) => {
                    const isCurrent = bm.pageNumber === currentPage;
                    return (
                      <div
                        key={bm.id || bm.pageNumber}
                        data-testid={`reader-bookmark-item-${bm.pageNumber}`}
                        className={`rounded-xl border px-3 py-2.5 flex items-center justify-between gap-2 transition-colors ${
                          isCurrent
                            ? 'bg-[#E52521]/12 border-[#E52521]/45'
                            : 'bg-white/[0.04] border-white/10 hover:border-white/20'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onSelectPage(bm.pageNumber);
                            onClose();
                          }}
                          className="flex-1 min-w-0 flex items-start gap-2.5 text-start"
                        >
                          <Bookmark className="w-4 h-4 text-[#E52521] fill-current shrink-0 mt-0.5" />
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-extrabold text-white truncate">
                              {bm.label || t('readerBookmarkUntitled')}
                            </p>
                            <p className="text-[11px] font-mono text-white/55 mt-0.5 tabular-nums">
                              {isEn ? `Page ${bm.pageNumber}` : `صفحة ${bm.pageNumber}`}
                            </p>
                          </div>
                        </button>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            data-testid={`reader-bookmark-edit-${bm.pageNumber}`}
                            onClick={() => startEditBookmark(bm)}
                            aria-label={t('readerBookmarkEditAria')}
                            className="w-8 h-8 rounded-lg text-white/60 hover:text-white hover:bg-white/10 flex items-center justify-center transition-colors"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            data-testid={`reader-bookmark-delete-${bm.pageNumber}`}
                            onClick={() => onRemoveBookmark?.(bm.pageNumber)}
                            aria-label={t('readerBookmarkRemoved')}
                            className="w-8 h-8 rounded-lg text-white/55 hover:text-[#F87171] hover:bg-red-500/15 flex items-center justify-center transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function PaperTonePopover({ open, paperTone, onSelectTone, onClose }) {
  const { t } = useI18n();
  if (!open) return null;

  const activeTone = normalizeReaderTone(paperTone);
  const tones = [
    {
      id: 'original',
      label: t('readerToneOriginal'),
      bg: '#FFFFFF',
      text: '#111111',
      border: '#D4D4D8',
    },
    {
      id: 'smart-dark',
      label: t('readerToneSmartDark'),
      bg: '#121216',
      text: '#F4F4F5',
      border: '#E52521',
    },
    {
      id: 'sepia',
      label: t('readerToneSepia'),
      bg: '#F4ECD8',
      text: '#3F3221',
      border: '#D6C6A4',
    },
  ];

  return (
    <div
      data-reader-floating-ui="true"
      data-testid="paper-tone-popover"
      onClick={(e) => e.stopPropagation()}
      className="w-80 max-w-[92vw] rounded-2xl bg-[#141417]/96 border border-white/14 p-3.5 text-white shadow-2xl backdrop-blur-xl space-y-2.5"
    >
      <div className="flex items-center justify-between">
        <span className="text-xs font-extrabold text-white/90">{t('readerToneTitle')}</span>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('close')}
          className="w-6 h-6 rounded-md text-white/50 hover:text-white flex items-center justify-center"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {tones.map((tone) => {
          const active = activeTone === tone.id;
          return (
            <button
              key={tone.id}
              type="button"
              data-testid={`paper-tone-${tone.id}`}
              onClick={() => {
                onSelectTone(tone.id);
                onClose();
              }}
              className={`rounded-xl p-2.5 border text-center transition-all flex flex-col items-center gap-2 ${
                active
                  ? 'border-[#E52521] bg-[#E52521]/15'
                  : 'border-white/10 bg-white/[0.03] hover:border-white/25'
              }`}
            >
              <span
                className="w-7 h-7 rounded-full shrink-0 flex items-center justify-center text-[11px] font-black border"
                style={{ backgroundColor: tone.bg, color: tone.text, borderColor: tone.border }}
              >
                {active ? <Check className="w-3.5 h-3.5" /> : 'أ'}
              </span>
              <span className="text-[11px] font-bold leading-tight text-white/90">
                {tone.label}
              </span>
            </button>
          );
        })}
      </div>
      <p className="text-[10px] text-white/50 leading-relaxed">{t('readerThemePerDocHint')}</p>
    </div>
  );
}

export function QuickFileActionsSheet({
  open,
  rotation,
  viewMode,
  onRotate,
  onToggleViewMode,
  onDownload,
  onClose,
}) {
  const { t } = useI18n();
  if (!open) return null;

  const actions = [
    {
      id: 'rotate',
      label: t('readerActionRotate'),
      meta: `${rotation}°`,
      Icon: RotateCw,
      onClick: () => {
        onRotate();
      },
    },
    {
      id: 'view-mode',
      label: viewMode === 'continuous' ? t('readerActionSinglePage') : t('readerActionContinuous'),
      meta: viewMode === 'continuous' ? t('readerActionContinuous') : t('readerActionSinglePage'),
      Icon: viewMode === 'continuous' ? FileText : ScrollText,
      onClick: () => {
        onToggleViewMode();
        onClose();
      },
    },
    {
      id: 'download',
      label: t('readerActionShare'),
      meta: 'PDF',
      Icon: Download,
      onClick: () => {
        onDownload();
        onClose();
      },
    },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      data-reader-floating-ui="true"
      data-testid="reader-actions-sheet"
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-sm rounded-t-3xl sm:rounded-2xl bg-[#111114] border border-white/12 p-4 pb-6 sm:pb-4 text-white shadow-2xl space-y-3"
      >
        <div className="w-10 h-1 rounded-full bg-white/20 mx-auto sm:hidden" />
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-black">{t('readerActionsTitle')}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="w-8 h-8 rounded-lg bg-white/[0.06] flex items-center justify-center text-white/70"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="space-y-1.5">
          {actions.map(({ id, label, meta, Icon, onClick }) => (
            <button
              key={id}
              type="button"
              data-testid={`reader-action-${id}`}
              onClick={onClick}
              className="w-full rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/10 px-3.5 py-3 flex items-center justify-between gap-3 transition-colors"
            >
              <span className="flex items-center gap-3 text-sm font-bold text-white">
                <Icon className="w-4 h-4 text-[#E52521]" />
                {label}
              </span>
              <span className="text-[11px] font-mono text-white/50">{meta}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
