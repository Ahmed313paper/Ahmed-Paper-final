import React, { useState } from 'react';
import { HelpCircle, ChevronDown } from 'lucide-react';
import { useI18n } from '../utils/i18n.js';
import { getLocalizedTool } from '../utils/toolsRegistry.js';

export function ToolInfoAccordion({ tool: rawTool }) {
  const { lang, t } = useI18n();
  const [isOpen, setIsOpen] = useState(false);

  const tool = getLocalizedTool(rawTool, lang);
  if (!tool || !tool.guide) return null;

  return (
    <section
      aria-label={`${t('toolGuidePrefix')} ${tool.title}${t('toolGuideSuffix')}`}
      className="mt-8 rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] overflow-hidden"
    >
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-expanded={isOpen}
        data-testid="tool-info-accordion-trigger"
        className="w-full flex items-center justify-between gap-3 px-5 py-4 text-start hover:bg-black/[0.02] dark:hover:bg-white/[0.02] transition-colors"
      >
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-8 h-8 rounded-xl bg-[#E52521]/10 text-[#E52521] flex items-center justify-center shrink-0">
            <HelpCircle className="w-4 h-4" />
          </span>
          <span className="text-sm sm:text-base font-bold text-[#09090B] dark:text-[#FFFFFF] truncate">
            {t('toolGuidePrefix')} {tool.title}
            {t('toolGuideSuffix')}
          </span>
        </div>
        <ChevronDown
          className={`w-5 h-5 text-[#52525B] dark:text-[#A1A1AA] shrink-0 transition-transform duration-200 ${
            isOpen ? 'rotate-180 text-[#E52521]' : ''
          }`}
        />
      </button>

      <div
        className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
          isOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'
        }`}
      >
        <div className="overflow-hidden">
          {isOpen && (
            <div
              data-testid="tool-info-accordion-content"
              className="px-5 pb-5 pt-2 border-t border-[#E5E7EB] dark:border-[#222226] grid grid-cols-1 md:grid-cols-3 gap-4"
            >
              <div className="rounded-xl bg-[#FAFAFA] dark:bg-[#141416] border border-[#E5E7EB] dark:border-[#222226] p-4 space-y-1.5">
                <h3 className="text-xs sm:text-sm font-extrabold text-[#E52521]">
                  {t('toolGuideWhat')}
                </h3>
                <p className="text-xs sm:text-sm text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">
                  {tool.guide.whatItDoes}
                </p>
              </div>

              <div className="rounded-xl bg-[#FAFAFA] dark:bg-[#141416] border border-[#E5E7EB] dark:border-[#222226] p-4 space-y-1.5">
                <h3 className="text-xs sm:text-sm font-extrabold text-[#E52521]">
                  {t('toolGuideWhen')}
                </h3>
                <p className="text-xs sm:text-sm text-[#52525B] dark:text-[#A1A1AA] leading-relaxed">
                  {tool.guide.whenNeeded}
                </p>
              </div>

              <div className="rounded-xl bg-[#FAFAFA] dark:bg-[#141416] border border-[#E5E7EB] dark:border-[#222226] p-4 space-y-2">
                <h3 className="text-xs sm:text-sm font-extrabold text-[#E52521]">
                  {t('toolGuideSteps')}
                </h3>
                <ol className="space-y-1.5 text-xs sm:text-sm text-[#52525B] dark:text-[#A1A1AA] leading-relaxed list-decimal list-inside">
                  {tool.guide.steps.map((step, idx) => (
                    <li key={idx}>{step}</li>
                  ))}
                </ol>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
