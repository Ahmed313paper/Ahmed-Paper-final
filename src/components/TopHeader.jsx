import React, { useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  ArrowRight,
  ArrowLeft,
  ChevronDown,
  Check,
  Download,
  FolderPlus,
  Search,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo.jsx';
import { V2_TOOLS, getToolById, getLocalizedTool } from '../utils/toolsRegistry.js';
import { useI18n } from '../utils/i18n.js';

export function TopHeader({
  activeToolId,
  showNewFolderButton = false,
  onNewFolderClick,
  onOpenFileSearch,
  onOpenDownloadCenter,
  hasUpdateAvailable = false,
  onBackHome,
  onSelectTool,
}) {
  const { lang, isRtl, t } = useI18n();
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const dropdownRef = useRef(null);

  const rawActiveTool = activeToolId ? getToolById(activeToolId) : null;
  const activeTool = rawActiveTool ? getLocalizedTool(rawActiveTool, lang) : null;

  useEffect(() => {
    setSwitcherOpen(false);
  }, [activeToolId]);

  useEffect(() => {
    if (!switcherOpen) return undefined;
    const handleOutside = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setSwitcherOpen(false);
      }
    };
    const handleEscape = (e) => {
      if (e.key === 'Escape') setSwitcherOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [switcherOpen]);

  const isNativePlatform = (() => {
    try {
      return Capacitor.isNativePlatform();
    } catch {
      return false;
    }
  })();

  const BackIcon = isRtl ? ArrowRight : ArrowLeft;

  return (
    <header
      className="ap-top-header select-none shrink-0 relative z-20 isolate pointer-events-auto box-border h-auto min-h-14 pt-[calc(env(safe-area-inset-top)+0.75rem)] pb-2 bg-[#FFFFFF] dark:bg-[#0B0B0D] border-b border-[#E5E7EB] dark:border-[#222226] transition-colors"
    >
      <div className="ap-top-header-inner min-h-10 max-w-6xl mx-auto px-3 sm:px-6 flex items-center justify-between gap-2">
        {activeTool ? (
          <>
            {/* Back button */}
            <button
              type="button"
              onClick={onBackHome}
              data-testid="workspace-back-btn"
              className="inline-flex items-center gap-1.5 px-3 h-10 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] text-xs sm:text-sm font-bold text-[#09090B] dark:text-[#FFFFFF] hover:border-[#E52521]/60 transition-colors shrink-0 whitespace-nowrap"
            >
              <BackIcon className="w-4 h-4 text-[#E52521]" />
              <span>{t('back')}</span>
            </button>

            {/* Center: Clickable Tool Switcher dropdown */}
            <div ref={dropdownRef} className="relative min-w-0 flex justify-center">
              <button
                type="button"
                onClick={() => setSwitcherOpen((prev) => !prev)}
                data-testid="tool-switcher-trigger"
                aria-expanded={switcherOpen}
                aria-haspopup="menu"
                className="inline-flex items-center gap-2 px-3.5 h-10 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] hover:border-[#E52521]/60 transition-colors max-w-[210px] sm:max-w-xs"
              >
                <span className="text-xs sm:text-sm font-extrabold text-[#09090B] dark:text-[#FFFFFF] truncate">
                  {activeTool.title}
                </span>
                <ChevronDown
                  className={`w-4 h-4 text-[#E52521] shrink-0 transition-transform duration-150 ${
                    switcherOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {switcherOpen && (
                <div
                  role="menu"
                  data-ui-scroll="true"
                  data-testid="tool-switcher-menu"
                  className="no-scrollbar absolute top-[calc(100%+0.5rem)] left-1/2 -translate-x-1/2 w-72 sm:w-80 max-h-[75vh] overflow-y-auto rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#141416] shadow-2xl p-2 z-50"
                >
                  <div className="space-y-0.5">
                    {V2_TOOLS.map((rawTool) => {
                      const tool = getLocalizedTool(rawTool, lang);
                      const Icon = tool.icon;
                      const isCurrent = tool.id === activeTool.id;
                      return (
                        <button
                          key={tool.id}
                          type="button"
                          role="menuitem"
                          data-testid={`switcher-tool-${tool.id}`}
                          onClick={() => {
                            setSwitcherOpen(false);
                            onSelectTool(tool.id);
                          }}
                          className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-start transition-colors ${
                            isCurrent
                              ? 'bg-[#E52521]/10 text-[#09090B] dark:text-[#FFFFFF]'
                              : 'text-[#09090B] dark:text-[#FFFFFF] hover:bg-black/5 dark:hover:bg-white/5'
                          }`}
                        >
                          <span className="w-8 h-8 rounded-lg bg-[#FAFAFA] dark:bg-[#0D0D0F] border border-[#E5E7EB] dark:border-[#222226] flex items-center justify-center shrink-0">
                            <Icon className="w-4 h-4 text-[#E52521]" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-xs sm:text-sm font-bold truncate">
                              {tool.title}
                            </span>
                            <span className="block text-[11px] text-[#52525B] dark:text-[#A1A1AA] truncate">
                              {tool.shortDesc}
                            </span>
                          </span>
                          {isCurrent && <Check className="w-4 h-4 text-[#E52521] shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* End side: Compact wordmark */}
            <div className="flex items-center gap-2 shrink-0">
              <BrandLogo size="sm" compact showIcon={false} showVersion={false} />
            </div>
          </>
        ) : (
          <>
            {/* Minimal Brand Logo */}
            <button
              type="button"
              onClick={onBackHome}
              className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E52521] rounded-xl"
            >
              <BrandLogo size="sm" showIcon={false} showVersion={false} />
            </button>

            {/* Top-left slot (in RTL): Contextual "+ مجلد جديد" (My Library only) + Files-Only Search 🔍 + Download (Web only) */}
            <div className="flex items-center gap-1.5 shrink-0">
              {showNewFolderButton && (
                <button
                  type="button"
                  data-testid="folders-new-btn"
                  onClick={() => onNewFolderClick?.()}
                  className="h-9 px-3 rounded-xl bg-[#DC2626] hover:bg-[#B91C1C] text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors shadow-xs"
                >
                  <FolderPlus className="w-3.5 h-3.5 shrink-0" />
                  <span>{t('homeFoldersNewBtn')}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => onOpenFileSearch?.()}
                data-testid="header-search-toggle"
                aria-label={t('headerSearchFilesPlaceholder')}
                title={t('headerSearchFilesPlaceholder')}
                className="w-10 h-10 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] text-[#09090B] dark:text-[#FFFFFF] hover:border-[#E52521]/60 hover:text-[#E52521] inline-flex items-center justify-center transition-colors shrink-0"
              >
                <Search className="w-4 h-4" />
              </button>

              {!isNativePlatform && (
                <button
                  type="button"
                  onClick={onOpenDownloadCenter}
                  data-testid="header-download-btn"
                  aria-label={t('headerDownloadCenter')}
                  title={t('headerDownloadCenter')}
                  className="relative w-10 h-10 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] text-[#09090B] dark:text-[#FFFFFF] hover:border-[#E52521]/60 hover:text-[#E52521] inline-flex items-center justify-center transition-colors shrink-0"
                >
                  <Download className="w-4 h-4" />
                  {hasUpdateAvailable && (
                    <span
                      aria-hidden="true"
                      className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#E52521]"
                    />
                  )}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </header>
  );
}
