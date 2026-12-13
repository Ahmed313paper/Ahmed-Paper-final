import React, { useEffect, useState } from 'react';
import {
  LayoutGrid,
  Layers,
  Grid3x3,
  Scissors,
  Crop,
  ImagePlus,
  Images,
  FileText,
} from 'lucide-react';
import { PageManagerTool } from './PageManagerTool.jsx';
import { MergePdfTool } from './MergePdfTool.jsx';
import { SheetSlicerTool } from './SheetSlicerTool.jsx';
import { SpreadCutterTool } from './SpreadCutterTool.jsx';
import { TrimMarginsTool } from './TrimMarginsTool.jsx';
import { ImagesToPdfTool } from './ImagesToPdfTool.jsx';
import { PdfToImagesTool } from './PdfToImagesTool.jsx';
import { ExtractTextTool } from './ExtractTextTool.jsx';
import { ToolInfoAccordion } from '../ToolInfoAccordion.jsx';
import { getToolById } from '../../utils/toolsRegistry.js';
import { useI18n } from '../../utils/i18n.js';

function SubTabBar({ tabs, activeTab, onChange }) {
  return (
    <div
      role="tablist"
      className="select-none flex items-center gap-2.5 px-4 py-1.5 rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] max-w-full overflow-x-auto no-scrollbar"
    >
      {tabs.map((tab) => {
        const Icon = tab.icon;
        const isActive = activeTab === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            data-testid={`subtab-${tab.id}`}
            onClick={() => onChange(tab.id)}
            className={`inline-flex items-center gap-1.5 sm:gap-2 px-3 sm:px-4 py-2 rounded-xl text-xs sm:text-sm font-bold active:scale-[0.98] transition-all whitespace-nowrap shrink-0 ${
              isActive
                ? 'bg-[#E52521] text-white shadow-sm'
                : 'text-[#52525B] dark:text-[#A1A1AA] hover:text-[#09090B] dark:hover:text-[#FFFFFF] hover:bg-black/5 dark:hover:bg-white/5'
            }`}
          >
            <Icon className="w-4 h-4 shrink-0" />
            <span>{tab.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * Tool 1: Merge & Organize Pages
 */
export function MergeOrganizeWorkspace({
  incomingFile,
  onConsumeIncoming,
  onNotify,
  onLogActivity,
  settings,
}) {
  const { t } = useI18n();
  const [subTab, setSubTab] = useState('organize');
  const tool = getToolById('merge-organize');

  useEffect(() => {
    if (incomingFile?.subTab) {
      setSubTab(incomingFile.subTab);
    }
  }, [incomingFile]);

  const tabs = [
    { id: 'organize', label: t('tabPageOrganizer'), icon: LayoutGrid },
    { id: 'merge', label: t('tabMergePdfs'), icon: Layers },
  ];

  return (
    <div className="animate-tab-fade space-y-6" data-testid="workspace-merge-organize">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SubTabBar tabs={tabs} activeTab={subTab} onChange={setSubTab} />
      </div>

      {subTab === 'organize' ? (
        <PageManagerTool
          incomingFile={incomingFile}
          onConsumeIncoming={onConsumeIncoming}
          onNotify={onNotify}
          onLogActivity={onLogActivity}
          settings={settings}
        />
      ) : (
        <MergePdfTool
          incomingFile={incomingFile}
          onConsumeIncoming={onConsumeIncoming}
          onNotify={onNotify}
          onLogActivity={onLogActivity}
          settings={settings}
        />
      )}

      <ToolInfoAccordion tool={tool} />
    </div>
  );
}

/**
 * Tool 2: Crop & 1:1 Sheet Slicer
 */
export function CropSlicerWorkspace({
  incomingFile,
  onConsumeIncoming,
  onNotify,
  onLogActivity,
  settings,
}) {
  const { t } = useI18n();
  const [subTab, setSubTab] = useState('sheet-slicer');
  const tool = getToolById('crop-slicer');

  useEffect(() => {
    if (incomingFile?.subTab) {
      setSubTab(incomingFile.subTab);
    }
  }, [incomingFile]);

  const tabs = [
    { id: 'sheet-slicer', label: t('tabSheetSlicer'), icon: Grid3x3 },
    { id: 'spread-cutter', label: t('tabSpreadCutter'), icon: Scissors },
    { id: 'trim-margins', label: t('tabMarginTrimmer'), icon: Crop },
  ];

  return (
    <div className="animate-tab-fade space-y-6" data-testid="workspace-crop-slicer">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SubTabBar tabs={tabs} activeTab={subTab} onChange={setSubTab} />
      </div>

      {subTab === 'sheet-slicer' && (
        <SheetSlicerTool
          incomingFile={incomingFile}
          onConsumeIncoming={onConsumeIncoming}
          onNotify={onNotify}
          onLogActivity={onLogActivity}
          settings={settings}
        />
      )}

      {subTab === 'spread-cutter' && (
        <SpreadCutterTool
          incomingFile={incomingFile}
          onConsumeIncoming={onConsumeIncoming}
          onNotify={onNotify}
          onLogActivity={onLogActivity}
          settings={settings}
        />
      )}

      {subTab === 'trim-margins' && (
        <TrimMarginsTool
          incomingFile={incomingFile}
          onConsumeIncoming={onConsumeIncoming}
          onNotify={onNotify}
          onLogActivity={onLogActivity}
          settings={settings}
        />
      )}

      <ToolInfoAccordion tool={tool} />
    </div>
  );
}

/**
 * Tool 3: PDF, Images & Text Converter
 */
export function PdfImagesWorkspace({
  incomingFile,
  onConsumeIncoming,
  onNotify,
  onLogActivity,
  settings,
}) {
  const { t } = useI18n();
  const [subTab, setSubTab] = useState(() =>
    incomingFile ? incomingFile.subTab || 'pdf-to-images' : 'images-to-pdf'
  );
  const tool = getToolById('pdf-images');

  useEffect(() => {
    if (incomingFile) {
      setSubTab(incomingFile.subTab || 'pdf-to-images');
    }
  }, [incomingFile]);

  const tabs = [
    { id: 'images-to-pdf', label: t('tabImagesToPdf'), icon: ImagePlus },
    { id: 'pdf-to-images', label: t('tabPdfToImages'), icon: Images },
    { id: 'extract-text', label: t('tabPdfToText'), icon: FileText },
  ];

  return (
    <div className="animate-tab-fade space-y-6" data-testid="workspace-pdf-images">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SubTabBar tabs={tabs} activeTab={subTab} onChange={setSubTab} />
      </div>

      {subTab === 'images-to-pdf' && (
        <ImagesToPdfTool
          incomingFile={incomingFile}
          onConsumeIncoming={onConsumeIncoming}
          onNotify={onNotify}
          onLogActivity={onLogActivity}
          settings={settings}
        />
      )}

      {subTab === 'pdf-to-images' && (
        <PdfToImagesTool
          incomingFile={incomingFile}
          onConsumeIncoming={onConsumeIncoming}
          onNotify={onNotify}
          onLogActivity={onLogActivity}
          settings={settings}
        />
      )}

      {subTab === 'extract-text' && (
        <ExtractTextTool
          incomingFile={incomingFile}
          onConsumeIncoming={onConsumeIncoming}
          onNotify={onNotify}
          onLogActivity={onLogActivity}
          settings={settings}
        />
      )}

      <ToolInfoAccordion tool={tool} />
    </div>
  );
}
