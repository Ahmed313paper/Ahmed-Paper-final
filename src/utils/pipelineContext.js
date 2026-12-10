import { createContext, useContext } from 'react';

export const PipelineContext = createContext(null);

export function usePipelineContinue() {
  return useContext(PipelineContext);
}

/**
 * Shared context allowing every Actions tool, Scanner, and Focus Reader export
 * to save generated outputs ONCE into IndexedDB ("التحميلات") and trigger the
 * "تم الحفظ في التحميلات" toast with "فتح الآن" + "تنزيل" buttons.
 */
export const GeneratedOutputContext = createContext({
  saveGeneratedOutput: async () => null,
  openGeneratedPdfNow: async () => null,
  shareGeneratedFile: async () => null,
  openSheetPreview: () => {},
});

export function useSaveGeneratedDocument() {
  return useContext(GeneratedOutputContext);
}
