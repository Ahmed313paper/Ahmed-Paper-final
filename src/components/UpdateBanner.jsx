import React, { useMemo, useState } from 'react';
import { Sparkles, X, Download } from 'lucide-react';
import { useI18n } from '../utils/i18n.js';
import {
  buildCacheBustedDownloadUrl,
  detectUserPlatform,
  resolvePlatformUpdateInfo,
} from '../utils/versionUtils.js';

export function UpdateBanner({ remoteVersion, onOpenDownloadCenter }) {
  const { t, lang } = useI18n();
  const isEn = lang === 'en';
  const [dismissed, setDismissed] = useState(false);

  const detected = useMemo(() => detectUserPlatform(), []);
  const platformDownload = useMemo(
    () => resolvePlatformUpdateInfo(remoteVersion, detected.id),
    [remoteVersion, detected.id]
  );

  if (!remoteVersion || dismissed) return null;

  const targetShort = isEn ? detected.shortEn : detected.shortAr;
  const primaryLabel = platformDownload.label
    ? platformDownload.label
    : `${t('updateDownloadForPlatform')} ${targetShort}${
        platformDownload.size ? ` (${platformDownload.size})` : ''
      }`;

  return (
    <div
      data-testid="auto-update-banner"
      role="status"
      className="animate-tab-fade mb-5 rounded-2xl border border-[#E52521]/40 bg-[#E52521]/10 dark:bg-[#190B0B] px-4 py-3 flex flex-wrap items-center justify-between gap-3"
    >
      <div className="flex items-center gap-3 min-w-0">
        <span className="w-9 h-9 rounded-xl bg-[#E52521] text-white flex items-center justify-center shrink-0">
          <Sparkles className="w-4 h-4" />
        </span>
        <div className="min-w-0">
          <p className="text-xs sm:text-sm font-extrabold text-[#09090B] dark:text-white">
            {t('updateAvailableTitle')} ({remoteVersion.badge || `V${remoteVersion.latest}`})
          </p>
          <p className="text-[11px] text-[#52525B] dark:text-[#A1A1AA] truncate">
            {t('updateDetectedDevicePrefix')} {detected.displayName}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0 flex-wrap">
        {platformDownload.hasDirectDownload ? (
          <a
            href={buildCacheBustedDownloadUrl(platformDownload.url, remoteVersion?.latest)}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="update-banner-primary-link"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#E52521] hover:bg-[#C81E1A] text-white text-xs font-extrabold transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{primaryLabel}</span>
          </a>
        ) : (
          <button
            type="button"
            onClick={onOpenDownloadCenter}
            data-testid="update-banner-primary-btn"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#E52521] hover:bg-[#C81E1A] text-white text-xs font-extrabold transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{primaryLabel}</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label={t('updateDismiss')}
          className="w-8 h-8 rounded-xl text-[#52525B] dark:text-[#A1A1AA] hover:bg-black/5 dark:hover:bg-white/5 inline-flex items-center justify-center"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
