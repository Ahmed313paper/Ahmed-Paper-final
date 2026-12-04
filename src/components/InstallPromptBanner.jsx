import React, { useMemo, useState } from 'react';
import { Download, Share, PlusSquare, Compass, X } from 'lucide-react';
import { useI18n } from '../utils/i18n.js';
import { APP_ICON_URL } from '../utils/toolsRegistry.js';
import { detectIosEnvironment } from '../utils/versionUtils.js';

const DISMISS_KEY = 'ahmeds_paper_v25_install_banner_dismissed';

export function InstallPromptBanner({ canInstallPwa, onInstallPwa }) {
  const { t, lang } = useI18n();
  const isEn = lang === 'en';
  const iosEnv = useMemo(() => detectIosEnvironment(), []);
  const [dismissed, setDismissed] = useState(() => {
    try {
      return window.localStorage.getItem(DISMISS_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [showIosSteps, setShowIosSteps] = useState(false);

  const showIosInstallBanner = iosEnv.isIos && !iosEnv.isStandalone && !canInstallPwa;

  if ((!canInstallPwa && !showIosInstallBanner) || dismissed) return null;

  const handleDismiss = () => {
    setDismissed(true);
    try {
      window.localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      // Ignore storage errors
    }
  };

  return (
    <div
      data-testid="pwa-install-banner"
      className="animate-tab-fade mb-5 rounded-2xl border border-[#E52521]/30 bg-white dark:bg-[#0D0D0F] px-4 py-3 shadow-sm space-y-2.5"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-[#DC0000] overflow-hidden shrink-0">
            <img
              src={APP_ICON_URL}
              alt="AP"
              className="w-full h-full object-cover block"
            />
          </div>
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-extrabold text-[#09090B] dark:text-[#FFFFFF] truncate">
              {t('pwaBannerTitle')}
            </p>
            <p className="text-[11px] text-[#52525B] dark:text-[#A1A1AA] truncate">
              {showIosInstallBanner
                ? iosEnv.isInAppBrowser
                  ? isEn
                    ? 'Open in Safari to add Ahmed’s Paper to your Home Screen.'
                    : 'افتح الرابط في Safari لتثبيت أحمد بيبر على الشاشة الرئيسية.'
                  : isEn
                    ? 'Tap Share → Add to Home Screen for full-screen offline use.'
                    : 'اضغط مشاركة ثم «إضافة إلى الشاشة الرئيسية» للاستخدام بدون إنترنت.'
                : t('pwaBannerSubtitle')}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {canInstallPwa ? (
            <button
              type="button"
              onClick={() => onInstallPwa?.()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#E52521] text-white text-xs font-bold hover:bg-[#C81E1A] active:scale-[0.97] transition-all"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{t('pwaBannerInstall')}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setShowIosSteps((v) => !v)}
              data-testid="ios-install-steps-toggle"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#E52521] text-white text-xs font-bold hover:bg-[#C81E1A] active:scale-[0.97] transition-all"
            >
              <PlusSquare className="w-3.5 h-3.5" />
              <span>{isEn ? 'How to Install' : 'طريقة التثبيت'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleDismiss}
            aria-label={t('close')}
            className="w-8 h-8 rounded-xl text-[#52525B] dark:text-[#A1A1AA] hover:bg-black/5 dark:hover:bg-white/5 inline-flex items-center justify-center transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {showIosInstallBanner && showIosSteps && (
        <div
          data-testid="ios-install-steps-card"
          className="pt-2 border-t border-[#E5E7EB] dark:border-[#222226] grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] font-semibold text-[#09090B] dark:text-white"
        >
          <div className="flex items-center gap-2 px-2.5 py-2 rounded-xl bg-[#FAFAFA] dark:bg-[#141416]">
            <Compass className="w-3.5 h-3.5 text-[#E52521] shrink-0" />
            <span>1. {t('dlIosStep1')}</span>
          </div>
          <div className="flex items-center gap-2 px-2.5 py-2 rounded-xl bg-[#FAFAFA] dark:bg-[#141416]">
            <Share className="w-3.5 h-3.5 text-[#E52521] shrink-0" />
            <span>2. {t('dlIosStep2')}</span>
          </div>
          <div className="flex items-center gap-2 px-2.5 py-2 rounded-xl bg-[#FAFAFA] dark:bg-[#141416]">
            <PlusSquare className="w-3.5 h-3.5 text-[#E52521] shrink-0" />
            <span>3. {t('dlIosStep3')}</span>
          </div>
        </div>
      )}
    </div>
  );
}
