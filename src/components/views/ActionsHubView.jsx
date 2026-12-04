import React, { useMemo, useState } from 'react';
import { Star } from 'lucide-react';
import { V2_TOOLS, getLocalizedTool } from '../../utils/toolsRegistry.js';
import { useI18n } from '../../utils/i18n.js';
import { normalizeSearchString } from '../../utils/fileVault.js';

function CompactToolCard({ tool, index = 0, isFavorite, onOpenTool, onToggleFavorite }) {
  const { isRtl, t } = useI18n();
  const Icon = tool.icon;
  const [popping, setPopping] = useState(false);

  const handleStarClick = (e) => {
    e.stopPropagation();
    setPopping(true);
    window.setTimeout(() => setPopping(false), 240);
    onToggleFavorite?.(tool.id);
  };

  return (
    <div
      data-testid={`tool-card-${tool.id}`}
      style={{ animationDelay: `${index * 25}ms` }}
      className="ui-chrome animate-card-in group relative rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] hover:border-[#E52521]/60 active:scale-[0.985] transition-all duration-150 flex flex-col"
    >
      {/* Star Pin Toggle */}
      <button
        type="button"
        onClick={handleStarClick}
        data-testid={`star-tool-${tool.id}`}
        aria-label={
          isFavorite ? `${t('homeFavRemove')} ${tool.title}` : `${t('homeFavAdd')} ${tool.title}`
        }
        aria-pressed={isFavorite}
        className={`absolute top-2.5 ${
          isRtl ? 'left-2.5' : 'right-2.5'
        } z-10 w-8 h-8 rounded-xl inline-flex items-center justify-center transition-colors ${
          isFavorite
            ? 'bg-amber-500/10 text-amber-500'
            : 'text-[#A1A1AA] hover:text-amber-500 hover:bg-black/5 dark:hover:bg-white/5'
        }`}
      >
        <Star
          className={`w-4 h-4 ${isFavorite ? 'fill-amber-500' : ''} ${
            popping ? 'animate-star-pop' : ''
          }`}
        />
      </button>

      <button
        type="button"
        onClick={() => onOpenTool?.(tool.id)}
        className="w-full h-full p-3.5 sm:p-4 text-start flex flex-col items-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E52521] rounded-2xl"
      >
        <div className="w-10 h-10 rounded-xl bg-[#E52521]/10 text-[#E52521] flex items-center justify-center mb-3 group-hover:bg-[#E52521] group-hover:text-white transition-colors duration-150 shrink-0">
          <Icon className="w-5 h-5" />
        </div>

        <h3
          className={`text-xs sm:text-sm font-extrabold text-[#09090B] dark:text-[#FFFFFF] leading-snug line-clamp-1 w-full ${
            isRtl ? 'pl-6' : 'pr-6'
          }`}
        >
          {tool.shortTitle}
        </h3>

        <p
          dir={isRtl ? 'rtl' : 'ltr'}
          className="mt-1 text-[11px] sm:text-xs text-[#52525B] dark:text-[#A1A1AA] leading-snug line-clamp-1"
        >
          {tool.id === 'office-converter' && isRtl ? (
            <>
              <bdi dir="ltr">Word</bdi> و <bdi dir="ltr">Excel</bdi> و <bdi dir="ltr">PPT</bdi>
            </>
          ) : (
            tool.shortDesc
          )}
        </p>
      </button>
    </div>
  );
}

/**
 * V2.6 Actions Tab (Tools):
 * - Compact "Pinned Tools" row at top ONLY when 1+ tools are starred.
 * - Clean 2-column grid (4-col desktop) with crisp crimson-tinted icons and 3-4 word subtitles.
 */
export function ActionsHubView({
  favorites = [],
  searchQuery = '',
  onOpenTool,
  onToggleFavorite,
}) {
  const { lang, t } = useI18n();

  const localizedTools = useMemo(
    () => V2_TOOLS.map((tool) => getLocalizedTool(tool, lang)),
    [lang]
  );

  const pinnedTools = useMemo(
    () => localizedTools.filter((tool) => favorites.includes(tool.id)),
    [localizedTools, favorites]
  );

  const filteredTools = useMemo(() => {
    const q = normalizeSearchString(searchQuery);
    if (!q) return localizedTools;
    return localizedTools.filter((tool) => {
      const hay = normalizeSearchString(
        `${tool.title} ${tool.shortTitle} ${tool.shortDesc} ${tool.titleEn || ''} ${tool.shortDescEn || ''}`
      );
      return hay.includes(q);
    });
  }, [localizedTools, searchQuery]);

  return (
    <div className="space-y-5">
      {/* Pinned Tools Row — shown ONLY when user has starred one or more tools */}
      {pinnedTools.length > 0 && !searchQuery.trim() && (
        <section
          aria-label={t('actionsPinnedTitle')}
          data-testid="actions-pinned-row"
          className="space-y-2"
        >
          <div className="flex items-center gap-1.5">
            <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
            <h2 className="text-xs font-extrabold text-[#09090B] dark:text-[#FFFFFF]">
              {t('actionsPinnedTitle')}
            </h2>
          </div>

          <div
            data-ui-scroll="true"
            className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1"
          >
            {pinnedTools.map((tool) => {
              const Icon = tool.icon;
              return (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => onOpenTool?.(tool.id)}
                  data-testid={`pinned-tool-btn-${tool.id}`}
                  className="ui-chrome min-h-[42px] inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] hover:border-[#E52521]/60 transition-colors shrink-0"
                >
                  <Icon className="w-4 h-4 text-[#E52521] shrink-0" />
                  <span className="text-xs font-bold text-[#09090B] dark:text-[#FFFFFF] whitespace-nowrap">
                    {tool.shortTitle}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Compact 2-Column Tool Grid (4-col on lg desktop) */}
      <section aria-label={t('actionsAllToolsTitle')} className="space-y-2.5">
        <h2 className="text-xs font-extrabold text-[#52525B] dark:text-[#A1A1AA]">
          {t('actionsAllToolsTitle')}
        </h2>

        {filteredTools.length === 0 ? (
          <div className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-8 text-center">
            <p className="text-sm font-bold text-[#09090B] dark:text-white">{t('homeNoResults')}</p>
          </div>
        ) : (
          <div
            data-testid="actions-tools-grid"
            className="grid grid-cols-2 lg:grid-cols-4 gap-3"
          >
            {filteredTools.map((tool, index) => (
              <CompactToolCard
                key={tool.id}
                tool={tool}
                index={index}
                isFavorite={favorites.includes(tool.id)}
                onOpenTool={onOpenTool}
                onToggleFavorite={onToggleFavorite}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
