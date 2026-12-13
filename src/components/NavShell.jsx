import React from 'react';
import { FolderOpen, LayoutGrid, Plus, ScanLine, Settings } from 'lucide-react';
import { useI18n } from '../utils/i18n.js';
import { APP_ICON_URL } from '../utils/toolsRegistry.js';
import { triggerHaptic } from '../utils/useIsInstalledApp.js';

/**
 * V3.0 5-Slot Native Navigation Shell (Mobile Bottom Bar + Desktop Vertical Rail)
 * 1) Home / Files
 * 2) Actions / Tools
 * 3) Center Red + FAB (Quick-Create Sheet)
 * 4) Scanner (1-tap launch into Smart Document Scanner)
 * 5) Settings (Gear icon + silent red update indicator dot)
 */
export function NavShell({
  activeTab,
  activeToolId,
  hideMobileBar = false,
  hasUpdateAvailable = false,
  onSelectTab,
  onOpenQuickAction,
  onOpenScanner,
}) {
  const { isRtl, t } = useI18n();

  const handleTabTap = (id) => {
    triggerHaptic(10);
    if (id === 'scanner') {
      onOpenScanner?.();
      return;
    }
    onSelectTab(id);
  };

  const handleQuickTap = () => {
    triggerHaptic(10);
    onOpenQuickAction();
  };

  const NAV_ITEMS = [
    { id: 'home', label: t('navHome'), icon: FolderOpen },
    { id: 'actions', label: t('navActions'), icon: LayoutGrid },
    { id: 'quick', label: t('navQuickAction'), icon: Plus, isCenterAction: true },
    { id: 'scanner', label: t('navScanner'), icon: ScanLine },
    { id: 'account', label: t('navSettings'), icon: Settings, showUpdateDot: hasUpdateAvailable },
  ];

  const isSelected = (id) => {
    if (id === 'scanner') return activeToolId === 'smart-scanner';
    return !activeToolId && activeTab === id;
  };

  return (
    <>
      {/* Desktop Fixed Vertical Icon Rail (right-side in RTL, left-side in LTR) */}
      <aside
        aria-label={isRtl ? 'التنقل الرئيسي' : 'Primary Navigation'}
        data-testid="desktop-nav-rail"
        className={`hidden lg:flex fixed top-0 bottom-0 z-40 w-20 flex-col items-center justify-between py-5 bg-[#FAFAFA] dark:bg-[#000000] border-[#E5E7EB] dark:border-[#222226] ${
          isRtl ? 'right-0 border-l' : 'left-0 border-r'
        }`}
      >
        {/* Top AP Brand Icon */}
        <button
          type="button"
          onClick={() => handleTabTap('home')}
          aria-label={t('headerBackToHome')}
          className="w-11 h-11 rounded-2xl overflow-hidden bg-[#DC0000] transition-transform hover:scale-105 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E52521]"
        >
          <img src={APP_ICON_URL} alt="AP" className="w-full h-full object-cover block" />
        </button>

        {/* 5 Clean Navigation Icons */}
        <nav className="flex flex-col items-center gap-2.5 w-full px-2">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            if (item.isCenterAction) {
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={handleQuickTap}
                  data-testid="nav-quick-action-desktop"
                  aria-label={t('navQuickAria')}
                  title={item.label}
                  className="my-1 w-12 h-12 rounded-2xl bg-[#E52521] hover:bg-[#C81E1A] active:scale-[0.95] text-white flex items-center justify-center shadow-lg shadow-[#E52521]/25 transition-all"
                >
                  <Icon className="w-6 h-6" strokeWidth={2.5} />
                </button>
              );
            }

            const active = isSelected(item.id);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleTabTap(item.id)}
                data-testid={`nav-desktop-${item.id}`}
                aria-label={item.label}
                aria-current={active ? 'page' : undefined}
                title={item.label}
                className={`select-none group w-full py-2.5 rounded-2xl flex flex-col items-center justify-center gap-1 transition-colors ${
                  active
                    ? 'bg-[#E52521]/10 text-[#E52521]'
                    : 'text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FFFFFF] hover:bg-black/5 dark:hover:bg-white/5'
                }`}
              >
                <span className="relative inline-flex items-center justify-center">
                  <Icon className="w-5 h-5" strokeWidth={active ? 2.4 : 1.9} />
                  {item.showUpdateDot && (
                    <span
                      data-testid="nav-settings-update-dot-desktop"
                      aria-hidden="true"
                      className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-red-500 ring-2 ring-black animate-pulse"
                    />
                  )}
                </span>
                <span className="text-[10px] font-bold leading-none whitespace-nowrap">
                  {item.label}
                </span>
              </button>
            );
          })}
        </nav>

        <div className="h-4" aria-hidden="true" />
      </aside>

      {/* Mobile & Tablet Fixed Bottom Navigation Bar (5-slot) — hidden inside sub-tools and Focus Reader */}
      {!hideMobileBar && !activeToolId && (
        <nav
          aria-label={isRtl ? 'شريط التنقل السفلي' : 'Bottom Navigation'}
          data-testid="mobile-bottom-nav"
          style={{ paddingBottom: 'max(env(safe-area-inset-bottom, 0px), 10px)' }}
          className="ap-mobile-bottom-nav lg:hidden fixed bottom-0 inset-x-0 z-40 box-border h-auto bg-[#FAFAFA]/95 dark:bg-[#000000]/95 backdrop-blur-md border-t border-[#E5E7EB] dark:border-[#222226] px-3 sm:px-6 pt-1"
        >
          <div className="ap-mobile-nav-inner min-h-[56px] max-w-md sm:max-w-lg mx-auto grid grid-cols-5 items-center">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              if (item.isCenterAction) {
                return (
                  <div key={item.id} className="flex items-center justify-center">
                    <button
                      type="button"
                      onClick={handleQuickTap}
                      data-testid="nav-quick-action-mobile"
                      aria-label={t('navQuickAria')}
                      className="ap-mobile-quick-fab w-12 h-11 rounded-2xl bg-[#E52521] hover:bg-[#C81E1A] active:scale-[0.94] text-white flex items-center justify-center shadow-lg shadow-[#E52521]/30 transition-all"
                    >
                      <Icon className="w-6 h-6" strokeWidth={2.5} />
                    </button>
                  </div>
                );
              }

              const active = isSelected(item.id);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleTabTap(item.id)}
                  data-testid={`nav-mobile-${item.id}`}
                  aria-label={item.label}
                  aria-current={active ? 'page' : undefined}
                  className={`select-none h-full min-h-[44px] flex flex-col items-center justify-center gap-1 transition-colors ${
                    active
                      ? 'text-[#E52521]'
                      : 'text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FFFFFF]'
                  }`}
                >
                  <span className="relative inline-flex items-center justify-center">
                    <Icon className="w-5 h-5" strokeWidth={active ? 2.4 : 1.9} />
                    {item.showUpdateDot && (
                      <span
                        data-testid="nav-settings-update-dot-mobile"
                        aria-hidden="true"
                        className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-red-500 ring-2 ring-black animate-pulse"
                      />
                    )}
                  </span>
                  <span className="text-[10px] font-bold leading-none whitespace-nowrap">
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      )}
    </>
  );
}
