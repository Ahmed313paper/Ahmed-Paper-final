import React from 'react';

/**
 * V3.0 Part 3B — Sticky Non-Clipped Mobile Action Footer
 * Guarantees primary Download / Save / Export / Run buttons remain
 * persistently visible above Android gesture bars & iOS safe-area insets
 * across short mobile viewports without clipping or overlapping.
 */
export default function StickyActionFooter({
  children,
  className = '',
  testId = 'sticky-action-footer',
}) {
  return (
    <div
      data-testid={testId}
      className={`sticky bottom-0 z-20 shrink-0 -mx-4 sm:-mx-6 mt-5 px-4 sm:px-6 pt-3 pb-[calc(16px+env(safe-area-inset-bottom))] bg-[#FAFAFA]/95 dark:bg-[#0D0D0F]/95 backdrop-blur-md border-t border-[#E5E7EB] dark:border-[#222226] shadow-[0_-8px_24px_rgba(0,0,0,0.06)] dark:shadow-[0_-8px_28px_rgba(0,0,0,0.45)] ${className}`}
    >
      {children}
    </div>
  );
}
