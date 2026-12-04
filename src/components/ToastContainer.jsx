import React from 'react';
import { CheckCircle2, AlertTriangle, Info, X } from 'lucide-react';
import { useI18n } from '../utils/i18n.js';

export function ToastContainer({ toasts = [], onDismiss }) {
  const { isRtl, t } = useI18n();
  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className={`fixed bottom-24 z-50 flex flex-col gap-2.5 max-w-sm w-[calc(100vw-2rem)] ${
        isRtl ? 'left-4' : 'right-4'
      }`}
    >
      {toasts.map((toast) => {
        const isError = toast.type === 'error';
        const isSuccess = toast.type === 'success';
        const Icon = isError ? AlertTriangle : isSuccess ? CheckCircle2 : Info;
        const actions = Array.isArray(toast.actions) ? toast.actions : [];

        const toneClasses = isError
          ? 'border-[#E52521]/40 bg-red-50 dark:bg-[#190C0C] text-red-950 dark:text-red-100'
          : isSuccess
            ? 'border-emerald-500/40 bg-emerald-50 dark:bg-[#0B1712] text-emerald-950 dark:text-emerald-100'
            : 'border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#141416] text-[#09090B] dark:text-[#FFFFFF]';

        const iconColor = isError
          ? 'text-[#E52521]'
          : isSuccess
            ? 'text-emerald-600 dark:text-emerald-400'
            : 'text-[#E52521]';

        return (
          <div
            key={toast.id}
            role={isError ? 'alert' : 'status'}
            data-testid={toast.testId || 'app-toast'}
            className={`flex flex-col gap-2.5 rounded-2xl border px-4 py-3 shadow-2xl ${toneClasses}`}
          >
            <div className="flex items-start gap-3">
              <Icon className={`w-5 h-5 shrink-0 mt-0.5 ${iconColor}`} />
              <div className="flex-1 min-w-0">
                <p className="text-xs sm:text-sm font-bold leading-relaxed">
                  {toast.message}
                </p>
                {toast.subtext && (
                  <p className="text-[11px] opacity-80 truncate mt-0.5">
                    <bdi>{toast.subtext}</bdi>
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => onDismiss(toast.id)}
                aria-label={t('close')}
                className="text-current opacity-60 hover:opacity-100 transition-opacity p-0.5 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {actions.length > 0 && (
              <div className="flex items-center justify-end gap-2 pt-0.5">
                {actions.map((act, idx) => (
                  <button
                    key={`${toast.id}-act-${idx}`}
                    type="button"
                    data-testid={act.testId || `toast-action-${idx}`}
                    onClick={() => {
                      act.onClick?.();
                      if (act.dismissOnClick !== false) {
                        onDismiss(toast.id);
                      }
                    }}
                    className={`min-h-[32px] px-3 py-1 rounded-xl text-xs font-extrabold transition-all active:scale-[0.97] whitespace-nowrap ${
                      act.primary
                        ? 'bg-[#E52521] hover:bg-[#C81E1A] text-white'
                        : 'border border-current/20 bg-black/5 dark:bg-white/10 hover:bg-black/10 dark:hover:bg-white/15'
                    }`}
                  >
                    {act.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
