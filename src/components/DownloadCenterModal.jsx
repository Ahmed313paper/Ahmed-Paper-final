import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Download,
  ChevronDown,
  ExternalLink,
  CheckCircle2,
  Share,
  PlusSquare,
  Sparkles,
  Compass,
  Smartphone,
  Laptop,
  RefreshCw,
} from 'lucide-react';
import { useI18n } from '../utils/i18n.js';
import { APP_ICON_URL } from '../utils/toolsRegistry.js';
import {
  APP_VERSION_BADGE,
  LATEST_ANDROID_APK_URL,
  LOCAL_APP_VERSION,
  ORDERED_PLATFORM_IDS,
  buildCacheBustedDownloadUrl,
  compareSemver,
  detectIosEnvironment,
  detectUserPlatform,
  fetchLiveVersionManifest,
  forceCheckAndRefreshAppUpdate,
  resolvePlatformUpdateInfo,
} from '../utils/versionUtils.js';

const FALLBACK_VERSION_DATA = {
  latest: LOCAL_APP_VERSION,
  badge: APP_VERSION_BADGE,
  changelog: {
    ar: [
      'انتقال سلس وتمرير فائق الاستجابة مع مؤشر رقم صفحة عائم أثناء التصفح السريع.',
      'واجهة رئيسية مطوّرة ببطاقة متابعة قراءة مميزة، فرز ذكي، وشريط تقدم داخلي أنيق.',
      'هوية بصرية محدثة بالكامل مع أيقونة الإصدار الجديد وأنميشن افتتاح بالخط المائل.',
      'تحسينات شاملة للأداء وسرعة الفتح واستقرار الذاكرة مع خصوصية محلية 100%.',
    ],
    en: [
      'Silky-smooth scrolling with an interactive floating page indicator during fast navigation.',
      'Refined library home featuring an elevated Continue Reading card, smart sorting, and sleek inner progress bars.',
      'Refreshed V3.2 visual identity with the new app icon and clean italic brand styling.',
      'Comprehensive performance, launch speed, and memory stability improvements with 100% local privacy.',
    ],
  },
  downloads: {
    android: {
      latestUrl: LATEST_ANDROID_APK_URL,
      older: [{ version: 'V2.9', url: 'https://github.com/Ahmed313paper/Ahmed-Paper-v3/releases' }],
    },
  },
};

/**
 * V3.0 — Smart Platform-Detecting Update & Download Center Modal
 * Shows detected device badge, version comparison & release notes, ONE primary crimson
 * download/install button tailored to the detected OS, and tucks all other platforms
 * inside a subtle collapsed accordion ("التحميل لنظام آخر ▾").
 */
export function DownloadCenterModal({
  isOpen,
  onClose,
  versionInfo,
  canInstallPwa,
  isInstalledApp = false,
  isCheckingUpdates = false,
  onCheckUpdates,
  onInstallPwa,
}) {
  const { lang, t } = useI18n();
  const isEn = lang === 'en';

  const detected = useMemo(() => detectUserPlatform(), []);
  const iosEnv = useMemo(() => detectIosEnvironment(), []);
  const [otherPlatformsOpen, setOtherPlatformsOpen] = useState(false);
  const [selectedOtherOs, setSelectedOtherOs] = useState(null);
  const [olderOpen, setOlderOpen] = useState(false);
  const [liveVersionData, setLiveVersionData] = useState(null);
  const [linkNonce, setLinkNonce] = useState(() => Date.now());
  const [isRefreshingApp, setIsRefreshingApp] = useState(false);

  useEffect(() => {
    if (!isOpen) return undefined;
    setOtherPlatformsOpen(false);
    setSelectedOtherOs(null);
    setOlderOpen(false);
    setLinkNonce(Date.now());

    let cancelled = false;
    fetchLiveVersionManifest()
      .then((manifest) => {
        if (!cancelled && manifest) {
          setLiveVersionData(manifest);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onEsc = (e) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onEsc);
    return () => document.removeEventListener('keydown', onEsc);
  }, [isOpen, onClose]);

  const data = useMemo(() => {
    if (liveVersionData && versionInfo) {
      return compareSemver(liveVersionData.latest, versionInfo.latest) >= 0
        ? {
            ...versionInfo,
            ...liveVersionData,
            downloads: {
              ...(versionInfo.downloads || {}),
              ...(liveVersionData.downloads || {}),
            },
          }
        : versionInfo;
    }
    return liveVersionData || versionInfo || FALLBACK_VERSION_DATA;
  }, [liveVersionData, versionInfo]);

  if (!isOpen) return null;

  const hasRemoteUpdate = Boolean(
    data?.latest && compareSemver(data.latest, LOCAL_APP_VERSION) > 0
  );
  const activePlatformId = selectedOtherOs || detected.id;
  const activeDownload = resolvePlatformUpdateInfo(data, activePlatformId);
  const otherPlatformIds = ORDERED_PLATFORM_IDS.filter((id) => id !== detected.id);
  const changelogItems = Array.isArray(data?.changelog?.[lang])
    ? data.changelog[lang].slice(0, 4)
    : [];

  const refreshDownloadTimestamp = () => {
    setLinkNonce(Date.now());
    fetchLiveVersionManifest()
      .then((manifest) => {
        if (manifest) setLiveVersionData(manifest);
      })
      .catch(() => {});
  };

  const handleForceRefreshApp = async () => {
    if (isRefreshingApp) return;
    setIsRefreshingApp(true);
    try {
      await forceCheckAndRefreshAppUpdate();
    } finally {
      setIsRefreshingApp(false);
    }
  };

  const buildPrimaryLabel = (info) => {
    if (info.label) return info.label;
    const targetName = isEn ? info.meta.shortEn : info.meta.shortAr;
    const suffixParts = [];
    if (info.platform === 'android') suffixParts.push('APK');
    if (info.size) suffixParts.push(info.size);
    const suffix = suffixParts.length > 0 ? ` (${suffixParts.join(' • ')})` : '';
    return `${t('updateDownloadForPlatform')} ${targetName}${suffix}`;
  };

  const renderPlatformActionArea = (info) => {
    const plat = info.platform;

    // 1. Direct downloadable installer/APK from version.json (any OS with a URL!)
    if (info.hasDirectDownload) {
      const bustedHref = buildCacheBustedDownloadUrl(info.url, data?.latest, linkNonce);
      return (
        <div className="space-y-2.5">
          <a
            href={bustedHref}
            target="_blank"
            rel="noopener noreferrer"
            onClick={refreshDownloadTimestamp}
            data-testid={`dl-primary-btn-${plat}`}
            className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-[#E52521] hover:bg-[#C81E1A] active:scale-[0.98] text-white text-sm font-extrabold shadow-md shadow-[#E52521]/25 transition-all"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>{buildPrimaryLabel(info)}</span>
            <ExternalLink className="w-3.5 h-3.5 opacity-80 shrink-0" />
          </a>

          {plat === 'android' && !isInstalledApp && canInstallPwa && (
            <button
              type="button"
              onClick={() => onInstallPwa?.()}
              data-testid="dl-pwa-install-btn"
              className="w-full min-h-[40px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#0D0D0F] text-xs font-bold text-[#09090B] dark:text-white hover:border-[#E52521]/60 transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#E52521]" />
              <span>{t('dlInstallPwaBtn')}</span>
            </button>
          )}
        </div>
      );
    }

    // 2. iOS / iPadOS (Home Screen PWA guided steps when no direct IPA URL)
    if (plat === 'ios') {
      return (
        <div
          data-testid="dl-ios-guide"
          className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#0D0D0F] p-3.5 space-y-2.5"
        >
          {iosEnv.isInAppBrowser && (
            <div
              data-testid="dl-ios-inapp-hint"
              className="rounded-xl border border-[#E52521]/35 bg-[#E52521]/10 px-3 py-2 text-[11px] font-bold text-[#E52521]"
            >
              {isEn
                ? 'You are inside an in-app browser. Tap the menu and choose "Open in Safari" first.'
                : 'أنت تتصفح داخل متصفح داخلي. اضغط القائمة واختر «فتح في Safari» أولاً لإضافة التطبيق.'}
            </div>
          )}
          <p className="text-xs font-extrabold text-[#09090B] dark:text-white">
            {t('dlIosStepsTitle')}
          </p>
          <ol className="space-y-2 text-xs text-[#52525B] dark:text-[#A1A1AA]">
            <li className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-white dark:bg-[#141416] border border-[#E5E7EB] dark:border-[#222226]">
              <span className="font-semibold text-[#09090B] dark:text-white">1. {t('dlIosStep1')}</span>
              <Compass className="w-3.5 h-3.5 text-[#E52521] shrink-0" />
            </li>
            <li className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-white dark:bg-[#141416] border border-[#E5E7EB] dark:border-[#222226]">
              <span className="font-semibold text-[#09090B] dark:text-white">2. {t('dlIosStep2')}</span>
              <Share className="w-3.5 h-3.5 text-[#E52521] shrink-0" />
            </li>
            <li className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-white dark:bg-[#141416] border border-[#E5E7EB] dark:border-[#222226]">
              <span className="font-semibold text-[#09090B] dark:text-white">3. {t('dlIosStep3')}</span>
              <PlusSquare className="w-3.5 h-3.5 text-[#E52521] shrink-0" />
            </li>
          </ol>
        </div>
      );
    }

    // 3. Desktop (Windows / macOS / Linux) PWA Install or Guide
    const guideText =
      plat === 'mac' ? t('dlMacGuide') : plat === 'linux' ? t('dlLinuxGuide') : t('dlWinGuide');

    return (
      <div className="space-y-2.5">
        {canInstallPwa ? (
          <button
            type="button"
            onClick={() => onInstallPwa?.()}
            data-testid={`dl-primary-btn-${plat}`}
            className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-[#E52521] hover:bg-[#C81E1A] active:scale-[0.98] text-white text-sm font-extrabold shadow-md shadow-[#E52521]/25 transition-all"
          >
            <Download className="w-4 h-4" />
            <span>{buildPrimaryLabel(info)}</span>
          </button>
        ) : isInstalledApp ? (
          <div
            data-testid="dl-desktop-installed-badge"
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-xs sm:text-sm font-extrabold"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{t('dlInstalledBadge')}</span>
          </div>
        ) : (
          <div
            data-testid={`dl-primary-btn-${plat}`}
            className="rounded-xl border border-[#E52521]/30 bg-[#E52521]/8 p-3.5 space-y-1.5"
          >
            <p className="text-xs font-extrabold text-[#09090B] dark:text-white">
              {buildPrimaryLabel(info)}
            </p>
            <p className="text-[11px] text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">
              {guideText}
            </p>
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="download-center-title"
      data-testid="download-center-modal"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-xs p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        data-ui-scroll="true"
        className="animate-sheet-up no-scrollbar select-none w-full sm:max-w-lg max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border-t sm:border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#141416] p-5 pb-[calc(28px+env(safe-area-inset-bottom))] sm:p-6 shadow-2xl space-y-4"
      >
        {/* Header with Official Crimson AP Icon */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-[#DC0000] overflow-hidden shrink-0">
              <img src={APP_ICON_URL} alt="AP" className="w-full h-full object-cover block" />
            </div>
            <div className="min-w-0">
              <h2
                id="download-center-title"
                className="text-base sm:text-lg font-extrabold text-[#09090B] dark:text-white truncate"
              >
                {t('dlTitle')}
              </h2>
              <p className="text-xs text-[#52525B] dark:text-[#A1A1AA] truncate">
                {t('dlSubtitle')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            data-testid="download-center-close"
            className="w-9 h-9 rounded-xl border border-[#E5E7EB] dark:border-[#222226] text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-white inline-flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Detected Device Badge + Version Comparison */}
        <div
          data-testid="dl-detected-platform"
          className="rounded-2xl border border-[#E52521]/25 bg-[#E52521]/8 px-3.5 py-3 flex flex-wrap items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2 text-xs font-bold text-[#09090B] dark:text-white">
            {detected.isMobile ? (
              <Smartphone className="w-4 h-4 text-[#E52521] shrink-0" />
            ) : (
              <Laptop className="w-4 h-4 text-[#E52521] shrink-0" />
            )}
            <span>
              {t('updateDetectedDevicePrefix')}{' '}
              <strong className="text-[#E52521]">{detected.displayName}</strong>
            </span>
          </div>

          <div dir="ltr" className="flex items-center gap-1.5 text-[11px] font-mono font-extrabold">
            <span className="px-2 py-0.5 rounded-md bg-black/10 dark:bg-white/10 text-[#09090B] dark:text-white">
              v{LOCAL_APP_VERSION}
            </span>
            {hasRemoteUpdate && (
              <>
                <span className="text-[#E52521]">→</span>
                <span className="px-2 py-0.5 rounded-md bg-[#E52521] text-white">
                  v{data.latest}
                </span>
              </>
            )}
          </div>
        </div>

        {/* Primary Single-Button Platform Card */}
        <div className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#0D0D0F] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-[#09090B] dark:text-white">
              {isEn ? activeDownload.meta.labelEn : activeDownload.meta.labelAr}
            </span>
            {selectedOtherOs && (
              <button
                type="button"
                onClick={() => setSelectedOtherOs(null)}
                className="text-[11px] font-bold text-[#E52521] hover:underline"
              >
                {isEn ? `Back to ${detected.displayName}` : `العودة إلى ${detected.displayName}`}
              </button>
            )}
          </div>

          {renderPlatformActionArea(activeDownload)}

          {onCheckUpdates && (
            <button
              type="button"
              disabled={isCheckingUpdates}
              onClick={() => {
                refreshDownloadTimestamp();
                onCheckUpdates();
              }}
              data-testid="dl-check-updates-btn"
              className="w-full min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#141416] text-xs font-bold text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-white transition-colors"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 text-[#E52521] ${isCheckingUpdates ? 'animate-spin' : ''}`}
              />
              <span>{t('updateCheckAgainBtn')}</span>
            </button>
          )}

          <button
            type="button"
            disabled={isRefreshingApp}
            onClick={handleForceRefreshApp}
            data-testid="dl-force-refresh-btn"
            className="w-full min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-[#E52521]/30 bg-[#E52521]/8 text-xs font-extrabold text-[#E52521] hover:bg-[#E52521]/14 transition-colors disabled:opacity-55"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingApp ? 'animate-spin' : ''}`} />
            <span>{isEn ? 'Check & Refresh App Now' : 'فحص وتحديث التطبيق الآن'}</span>
          </button>
        </div>

        {/* Release Notes (when present in version.json) */}
        {changelogItems.length > 0 && (
          <div className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#0D0D0F] p-3.5 space-y-2">
            <p className="text-xs font-extrabold text-[#09090B] dark:text-white">
              {t('updateReleaseNotesTitle')}
            </p>
            <ul className="space-y-1.5 text-[11px] text-[#52525B] dark:text-[#A1A1AA] leading-relaxed list-disc ps-4">
              {changelogItems.map((note, idx) => (
                <li key={idx}>{note}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Collapsed Accordion for ALL Other Platforms ("التحميل لنظام آخر ▾") */}
        <div className="rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#0D0D0F] overflow-hidden">
          <button
            type="button"
            onClick={() => setOtherPlatformsOpen((v) => !v)}
            aria-expanded={otherPlatformsOpen}
            data-testid="dl-other-platforms-toggle"
            className="w-full flex items-center justify-between px-4 py-3 text-xs font-bold text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-white transition-colors"
          >
            <span>{t('updateOtherPlatformsToggle')}</span>
            <ChevronDown
              className={`w-4 h-4 transition-transform duration-150 ${
                otherPlatformsOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {otherPlatformsOpen && (
            <div
              data-testid="dl-other-platforms-panel"
              className="px-3 pb-3 pt-1.5 border-t border-[#E5E7EB] dark:border-[#222226] space-y-1.5"
            >
              {otherPlatformIds.map((pid) => {
                const info = resolvePlatformUpdateInfo(data, pid);
                const isSelected = activePlatformId === pid;
                if (info.hasDirectDownload) {
                  return (
                    <a
                      key={pid}
                      href={buildCacheBustedDownloadUrl(info.url, data?.latest, linkNonce)}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={refreshDownloadTimestamp}
                      data-testid={`dl-other-os-${pid}`}
                      className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-white dark:bg-[#141416] border border-[#E5E7EB] dark:border-[#222226] hover:border-[#E52521]/60 text-xs font-bold text-[#09090B] dark:text-white transition-colors"
                    >
                      <span>{isEn ? info.meta.labelEn : info.meta.labelAr}</span>
                      <span className="inline-flex items-center gap-1 text-[11px] text-[#E52521]">
                        {info.size && <span dir="ltr">{info.size}</span>}
                        <ExternalLink className="w-3.5 h-3.5" />
                      </span>
                    </a>
                  );
                }
                return (
                  <button
                    key={pid}
                    type="button"
                    data-testid={`dl-other-os-${pid}`}
                    onClick={() => setSelectedOtherOs(pid)}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border text-xs font-bold transition-colors ${
                      isSelected
                        ? 'bg-[#E52521]/10 border-[#E52521] text-[#E52521]'
                        : 'bg-white dark:bg-[#141416] border-[#E5E7EB] dark:border-[#222226] hover:border-[#E52521]/60 text-[#09090B] dark:text-white'
                    }`}
                  >
                    <span>{isEn ? info.meta.labelEn : info.meta.labelAr}</span>
                    <span className="text-[10px] opacity-70">{info.meta.defaultExt}</span>
                  </button>
                );
              })}

              {activeDownload.older.length > 0 && (
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => setOlderOpen((v) => !v)}
                    className="text-[11px] font-bold text-[#71717A] hover:text-[#E52521] px-1"
                  >
                    {t('dlOlderVersions')} {olderOpen ? '▴' : '▾'}
                  </button>
                  {olderOpen && (
                    <div className="mt-1.5 space-y-1">
                      {activeDownload.older.map((item) => (
                        <a
                          key={item.version}
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center justify-between px-3 py-2 rounded-xl bg-white dark:bg-[#141416] border border-[#E5E7EB] dark:border-[#222226] text-[11px] font-bold text-[#09090B] dark:text-white"
                        >
                          <span>Ahmed&apos;s Paper {item.version}</span>
                          <ExternalLink className="w-3 h-3 text-[#E52521]" />
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
