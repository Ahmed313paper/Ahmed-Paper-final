import React from 'react';
import { AlertTriangle, RotateCcw, Home } from 'lucide-react';
import { useI18n } from '../utils/i18n.js';
import MivraLogo from './MivraLogo.jsx';

class ModuleErrorBoundaryInner extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.message ? String(error.message).slice(0, 180) : '',
    };
  }

  componentDidCatch() {
    // Contained safely within this module boundary without crashing the shell.
  }

  componentDidUpdate(prevProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, errorMessage: '' });
    }
  }

  handleRetry = () => {
    this.setState({ hasError: false, errorMessage: '' });
    this.props.onRetry?.();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const {
      moduleName,
      onBackHome,
      testId = 'module-error-boundary',
      title,
      description,
      retryLabel,
      backHomeLabel,
      compact = false,
    } = this.props;

    return (
      <div
        data-testid={testId}
        role="alert"
        className={`w-full flex items-center justify-center ${
          compact ? 'py-8 px-4' : 'min-h-[55vh] py-12 px-4'
        }`}
      >
        <div className="w-full max-w-md rounded-3xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-6 sm:p-7 shadow-xl text-center space-y-5 animate-pop-in">
          <div className="flex flex-col items-center gap-3">
            <MivraLogo size="sm" variant="mark" />
            <div className="w-12 h-12 rounded-2xl bg-[#E52521]/10 border border-[#E52521]/25 text-[#E52521] flex items-center justify-center">
              <AlertTriangle className="w-6 h-6" />
            </div>
          </div>

          <div className="space-y-1.5">
            <h2 className="text-base sm:text-lg font-extrabold text-[#09090B] dark:text-white">
              {title}
            </h2>
            {moduleName && (
              <p className="text-[11px] font-bold uppercase tracking-wider text-[#E52521]">
                {moduleName}
              </p>
            )}
            <p className="text-xs sm:text-sm text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">
              {description}
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={this.handleRetry}
              data-testid={`${testId}-retry`}
              className="flex-1 min-h-[44px] px-4 py-2.5 rounded-2xl bg-[#E52521] hover:bg-[#C81E1A] active:scale-[0.97] text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-all"
            >
              <RotateCcw className="w-4 h-4" />
              <span>{retryLabel}</span>
            </button>
            {onBackHome && (
              <button
                type="button"
                onClick={() => {
                  this.setState({ hasError: false, errorMessage: '' });
                  onBackHome();
                }}
                data-testid={`${testId}-home`}
                className="flex-1 min-h-[44px] px-4 py-2.5 rounded-2xl border border-[#E5E7EB] dark:border-[#27272A] bg-[#FAFAFA] dark:bg-[#141418] hover:bg-black/5 dark:hover:bg-white/5 active:scale-[0.97] text-[#09090B] dark:text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-all"
              >
                <Home className="w-4 h-4" />
                <span>{backHomeLabel}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
}

export default function ModuleErrorBoundary({
  children,
  moduleName,
  onBackHome,
  onRetry,
  resetKey,
  testId,
  compact = false,
}) {
  const { t } = useI18n();
  return (
    <ModuleErrorBoundaryInner
      moduleName={moduleName}
      onBackHome={onBackHome}
      onRetry={onRetry}
      resetKey={resetKey}
      testId={testId}
      compact={compact}
      title={t('errorBoundaryTitle')}
      description={t('errorBoundaryDesc')}
      retryLabel={t('errorBoundaryRetry')}
      backHomeLabel={t('errorBoundaryBackHome')}
    >
      {children}
    </ModuleErrorBoundaryInner>
  );
}
