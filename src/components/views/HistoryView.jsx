import React, { useMemo, useState } from 'react';
import { Clock, Trash2, ExternalLink, FileText, Filter } from 'lucide-react';
import { V2_TOOLS, getToolById, getLocalizedTool } from '../../utils/toolsRegistry.js';
import { formatArabicRelativeTime } from '../../utils/storage.js';
import { useI18n } from '../../utils/i18n.js';

export function HistoryView({
  history = [],
  onOpenTool,
  onDeleteEntry,
  onClearHistory,
}) {
  const { lang, t } = useI18n();
  const isEn = lang === 'en';
  const [filterToolId, setFilterToolId] = useState('all');
  const [confirmClear, setConfirmClear] = useState(false);

  const filtered = useMemo(() => {
    if (filterToolId === 'all') return history;
    return history.filter((item) => item.toolId === filterToolId);
  }, [history, filterToolId]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-[#09090B] dark:text-[#FFFFFF]">
            {t('historyTitle')}
          </h1>
          <p className="mt-1 text-sm text-[#52525B] dark:text-[#A1A1AA]">
            {t('historySubtitle')}
          </p>
        </div>

        {history.length > 0 && (
          <div className="flex items-center gap-2">
            {confirmClear ? (
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-[#E52521]/40 bg-[#E52521]/10">
                <span className="text-xs font-bold text-[#09090B] dark:text-[#FFFFFF]">
                  {isEn ? 'Confirm clear?' : 'تأكيد المسح؟'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onClearHistory();
                    setConfirmClear(false);
                  }}
                  data-testid="confirm-clear-history-btn"
                  className="px-2.5 py-1 rounded-lg bg-[#E52521] text-white text-xs font-bold"
                >
                  {isEn ? 'Yes, Clear' : 'نعم، مسح'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="px-2 py-1 rounded-lg text-xs font-bold text-[#52525B] dark:text-[#A1A1AA]"
                >
                  {t('cancel')}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                data-testid="clear-history-btn"
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] text-xs sm:text-sm font-bold text-[#E52521] hover:border-[#E52521]/60 transition-colors"
              >
                <Trash2 className="w-4 h-4" />
                <span>{t('historyClearAll')}</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Tool Filter Bar */}
      {history.length > 0 && (
        <div
          data-ui-scroll="true"
          className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1"
        >
          <Filter className="w-4 h-4 text-[#A1A1AA] shrink-0" />
          <button
            type="button"
            onClick={() => setFilterToolId('all')}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-colors ${
              filterToolId === 'all'
                ? 'bg-[#E52521] text-white'
                : 'border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] text-[#52525B] dark:text-[#A1A1AA]'
            }`}
          >
            {isEn ? `All (${history.length})` : `الكل (${history.length})`}
          </button>
          {V2_TOOLS.map((rawTool) => {
            const count = history.filter((h) => h.toolId === rawTool.id).length;
            if (count === 0) return null;
            const tool = getLocalizedTool(rawTool, lang);
            return (
              <button
                key={tool.id}
                type="button"
                onClick={() => setFilterToolId(tool.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-colors ${
                  filterToolId === tool.id
                    ? 'bg-[#E52521] text-white'
                    : 'border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] text-[#52525B] dark:text-[#A1A1AA]'
                }`}
              >
                {tool.shortTitle} ({count})
              </button>
            );
          })}
        </div>
      )}

      {filtered.length === 0 ? (
        <div
          data-testid="history-empty-state"
          className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-10 text-center flex flex-col items-center"
        >
          <div className="w-14 h-14 rounded-2xl bg-[#FAFAFA] dark:bg-[#141416] border border-[#E5E7EB] dark:border-[#222226] text-[#A1A1AA] flex items-center justify-center mb-4">
            <Clock className="w-6 h-6" />
          </div>
          <h2 className="text-base sm:text-lg font-extrabold text-[#09090B] dark:text-[#FFFFFF]">
            {t('historyEmptyTitle')}
          </h2>
          <p className="mt-1.5 text-xs sm:text-sm text-[#52525B] dark:text-[#A1A1AA] max-w-md">
            {t('historyEmptyDesc')}
          </p>
        </div>
      ) : (
        <div data-testid="history-list" className="space-y-3">
          {filtered.map((entry) => {
            const rawTool = getToolById(entry.toolId);
            const matchedTool = rawTool ? getLocalizedTool(rawTool, lang) : null;
            const Icon = matchedTool?.icon || FileText;
            return (
              <div
                key={entry.id}
                data-testid="history-item"
                className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-4 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <div className="w-10 h-10 rounded-xl bg-[#E52521]/10 text-[#E52521] flex items-center justify-center shrink-0">
                    <Icon className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-extrabold text-[#E52521]">
                        {matchedTool?.title || entry.toolName || 'PDF Tool'}
                      </span>
                      <span className="text-[11px] text-[#52525B] dark:text-[#A1A1AA]">
                        · {formatArabicRelativeTime(entry.timestamp, lang)}
                      </span>
                    </div>
                    <p className="mt-0.5 text-sm font-bold text-[#09090B] dark:text-[#FFFFFF] truncate">
                      <bdi>{entry.fileName}</bdi>
                    </p>
                    {entry.details && (
                      <p className="mt-0.5 text-xs text-[#52525B] dark:text-[#A1A1AA]">
                        {entry.details}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {matchedTool && (
                    <button
                      type="button"
                      onClick={() => onOpenTool(matchedTool.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] text-xs font-bold text-[#09090B] dark:text-[#FFFFFF] hover:border-[#E52521]/60 transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5 text-[#E52521]" />
                      <span>{t('homeOpenTool')}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onDeleteEntry(entry.id)}
                    aria-label={isEn ? 'Delete history item' : 'حذف هذا العنصر من السجل'}
                    className="w-9 h-9 rounded-xl border border-[#E5E7EB] dark:border-[#222226] text-[#52525B] dark:text-[#A1A1AA] hover:text-[#E52521] hover:border-[#E52521]/50 inline-flex items-center justify-center transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
