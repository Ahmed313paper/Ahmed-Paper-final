import React, { useMemo, useState } from 'react';
import { Download, FilePlus2, Sparkles } from 'lucide-react';
import { ToolInfoAccordion } from '../ToolInfoAccordion.jsx';
import { ProgressBar } from '../ProgressBar.jsx';
import { OutputActionsBar } from '../OutputActionsBar.jsx';
import StickyActionFooter from './StickyActionFooter.jsx';
import { getToolById } from '../../utils/toolsRegistry.js';
import {
  ISO_PAPER_SIZES,
  LAYOUT_OPTIONS,
  LINE_COLOR_PRESETS,
  MARGIN_PRESETS,
  MM_TO_PT,
  PAPER_THEMES,
  clipLineToRect,
  computeHeaderMetrics,
  generateBlankRuledPdf,
  resolvePageDimensionsPt,
} from '../../utils/blankPdfEngine.js';
import {
  downloadBytesDirect,
  formatArabicPages,
  getFriendlyPdfError,
} from '../../utils/format.js';
import { applyAutoSuffix } from '../../utils/storage.js';
import { useI18n } from '../../utils/i18n.js';
import { useSaveGeneratedDocument } from '../../utils/pipelineContext.js';

const SERIES_A_KEYS = ['A0', 'A1', 'A2', 'A3', 'A4', 'A5'];
const SERIES_B_KEYS = ['B0', 'B1', 'B2', 'B3', 'B4', 'B5'];

function LivePagePreviewSvg({
  sizeKey,
  orientation,
  customWidthMm,
  customHeightMm,
  layout,
  paperTheme,
  lineColor = 'default',
  marginSize = 'standard',
  includeHeader = true,
  lineSpacingMm,
  marginLine,
  gridSpacingMm,
  dotSpacingMm,
  isoSpacingMm,
}) {
  const dims = useMemo(
    () => resolvePageDimensionsPt({ sizeKey, orientation, customWidthMm, customHeightMm }),
    [sizeKey, orientation, customWidthMm, customHeightMm]
  );

  const baseTheme = PAPER_THEMES[paperTheme] || PAPER_THEMES.white;
  const colorPreset = LINE_COLOR_PRESETS[lineColor] || LINE_COLOR_PRESETS.default;
  const theme = useMemo(
    () => ({
      ...baseTheme,
      lineHex: colorPreset.hex || baseTheme.lineHex,
    }),
    [baseTheme, colorPreset]
  );

  const metrics = useMemo(
    () => computeHeaderMetrics(dims.widthPt, dims.heightPt, marginSize, includeHeader),
    [dims.widthPt, dims.heightPt, marginSize, includeHeader]
  );

  // Convert PDF bottom-left Y to SVG top-left Y: svgY = dims.heightPt - pdfY
  const toSvgY = (pdfY) => dims.heightPt - pdfY;
  const dividerSvgY = toSvgY(metrics.dividerY);
  const bodyBottomSvgY = toSvgY(metrics.bodyBottomY);
  const bodyLeftX = metrics.bodyLeftX;
  const bodyRightX = metrics.bodyRightX;
  const bodyW = bodyRightX - bodyLeftX;
  const bodyH = bodyBottomSvgY - dividerSvgY;

  const elements = useMemo(() => {
    const out = [];
    if (layout === 'blank') return out;

    if (layout === 'ruled') {
      const step = (Number(lineSpacingMm) || 8) * MM_TO_PT;
      let idx = 0;
      for (let y = dividerSvgY + step; y <= bodyBottomSvgY && idx < 180; y += step, idx++) {
        out.push(
          <line
            key={`r-${idx}`}
            x1={bodyLeftX}
            y1={y}
            x2={bodyRightX}
            y2={y}
            stroke={theme.lineHex}
            strokeWidth={Math.max(1.05, dims.widthPt * 0.0018)}
          />
        );
      }
      if (marginLine === 'right' || marginLine === 'left') {
        const inset = Math.max(24, Math.min(72, dims.widthPt * 0.08));
        const mx = marginLine === 'right' ? dims.widthPt - inset : inset;
        out.push(
          <line
            key="margin-red"
            x1={mx}
            y1={dividerSvgY}
            x2={mx}
            y2={dims.heightPt}
            stroke={theme.marginRedHex}
            strokeWidth={Math.max(1.2, dims.widthPt * 0.002)}
          />
        );
      }
      return out;
    }

    if (layout === 'grid') {
      const step = (Number(gridSpacingMm) || 5) * MM_TO_PT;
      const startY = dividerSvgY + step * 0.6;
      const strokeW = Math.max(0.45, dims.widthPt * 0.0008);
      let k = 0;
      for (let y = startY; y <= bodyBottomSvgY && k < 220; y += step, k++) {
        out.push(
          <line
            key={`gh-${k}`}
            x1={bodyLeftX}
            y1={y}
            x2={bodyRightX}
            y2={y}
            stroke={theme.lineHex}
            strokeWidth={strokeW}
          />
        );
      }
      let c = 0;
      for (let x = bodyLeftX; x <= bodyRightX + 0.1 && c < 220; x += step, c++) {
        out.push(
          <line
            key={`gv-${c}`}
            x1={x}
            y1={startY}
            x2={x}
            y2={bodyBottomSvgY}
            stroke={theme.lineHex}
            strokeWidth={strokeW}
          />
        );
      }
      return out;
    }

    if (layout === 'dotted') {
      const step = (Number(dotSpacingMm) || 5) * MM_TO_PT;
      // Keep SVG preview snappy on huge sheets (A0/B0) by increasing stride visually if > 900 dots
      const estCols = Math.ceil(bodyW / step);
      const estRows = Math.ceil(bodyH / step);
      const stride = estCols * estRows > 1100 ? Math.ceil(Math.sqrt((estCols * estRows) / 900)) : 1;
      const effStep = step * stride;
      const r = Math.max(0.85, dims.widthPt * 0.0016);
      let k = 0;
      for (let y = dividerSvgY + effStep; y <= bodyBottomSvgY; y += effStep) {
        for (let x = bodyLeftX + effStep * 0.5; x <= bodyRightX - effStep * 0.25; x += effStep) {
          out.push(
            <circle
              key={`d-${k++}`}
              cx={x}
              cy={y}
              r={r}
              fill={theme.lineHex}
            />
          );
        }
      }
      return out;
    }

    if (layout === 'music') {
      const lineGap = 2.6 * MM_TO_PT;
      const staveH = lineGap * 4;
      const staveGap = 11 * MM_TO_PT;
      const topM = 8 * MM_TO_PT;
      const sw = Math.max(0.6, dims.widthPt * 0.0011);
      let sIdx = 0;
      for (let y0 = dividerSvgY + topM; y0 + staveH <= bodyBottomSvgY && sIdx < 40; y0 += staveH + staveGap, sIdx++) {
        for (let i = 0; i < 5; i++) {
          const y = y0 + i * lineGap;
          out.push(
            <line
              key={`m-${sIdx}-${i}`}
              x1={bodyLeftX}
              y1={y}
              x2={bodyRightX}
              y2={y}
              stroke={theme.dividerHex}
              strokeOpacity={0.55}
              strokeWidth={sw}
            />
          );
        }
        out.push(
          <line key={`ml-${sIdx}`} x1={bodyLeftX} y1={y0} x2={bodyLeftX} y2={y0 + staveH} stroke={theme.dividerHex} strokeOpacity={0.6} strokeWidth={sw * 1.3} />,
          <line key={`mr-${sIdx}`} x1={bodyRightX} y1={y0} x2={bodyRightX} y2={y0 + staveH} stroke={theme.dividerHex} strokeOpacity={0.6} strokeWidth={sw * 1.3} />
        );
      }
      return out;
    }

    if (layout === 'isometric') {
      const rawStep = (Number(isoSpacingMm) || 8) * MM_TO_PT;
      const d = bodyW / rawStep > 55 ? bodyW / 45 : rawStep;
      const xmin = bodyLeftX;
      const xmax = bodyRightX;
      const ymin = dividerSvgY + 6;
      const ymax = bodyBottomSvgY;
      const dxVert = d * Math.cos(Math.PI / 6);
      const tan30 = Math.tan(Math.PI / 6);
      const sw = Math.max(0.45, dims.widthPt * 0.0008);
      let k = 0;

      for (let x = xmin; x <= xmax + 0.1; x += dxVert) {
        out.push(<line key={`iv-${k++}`} x1={x} y1={ymin} x2={x} y2={ymax} stroke={theme.lineHex} strokeWidth={sw} />);
      }
      const spanY = (xmax - xmin) * tan30;
      for (let y0 = ymin - spanY; y0 <= ymax + spanY; y0 += d) {
        const s1 = clipLineToRect(xmin, y0, xmax, y0 + spanY, xmin, ymin, xmax, ymax);
        if (s1) out.push(<line key={`ia-${k++}`} x1={s1.x1} y1={s1.y1} x2={s1.x2} y2={s1.y2} stroke={theme.lineHex} strokeWidth={sw} />);
      }
      for (let y0 = ymin; y0 <= ymax + spanY * 2; y0 += d) {
        const s2 = clipLineToRect(xmin, y0, xmax, y0 - spanY, xmin, ymin, xmax, ymax);
        if (s2) out.push(<line key={`ib-${k++}`} x1={s2.x1} y1={s2.y1} x2={s2.x2} y2={s2.y2} stroke={theme.lineHex} strokeWidth={sw} />);
      }
      return out;
    }

    if (layout === 'cornell') {
      const step = (Number(lineSpacingMm) || 8) * MM_TO_PT;
      const summaryH = Math.max(48, bodyH * 0.19);
      const summaryTopSvgY = bodyBottomSvgY - summaryH;
      const cueDividerX = bodyRightX - bodyW * 0.28;
      const sw = Math.max(0.6, dims.widthPt * 0.001);

      out.push(
        <line key="c-sum" x1={bodyLeftX} y1={summaryTopSvgY} x2={bodyRightX} y2={summaryTopSvgY} stroke={theme.dividerHex} strokeOpacity={0.55} strokeWidth={sw * 1.4} />,
        <line key="c-cue" x1={cueDividerX} y1={dividerSvgY} x2={cueDividerX} y2={summaryTopSvgY} stroke={theme.marginRedHex} strokeWidth={sw * 1.4} />
      );

      let k = 0;
      for (let y = dividerSvgY + step; y < summaryTopSvgY - 4 && k < 150; y += step, k++) {
        out.push(<line key={`cn-${k}`} x1={bodyLeftX} y1={y} x2={cueDividerX - 6} y2={y} stroke={theme.lineHex} strokeWidth={sw} />);
      }
      let s = 0;
      for (let y = summaryTopSvgY + step; y <= bodyBottomSvgY - 4 && s < 40; y += step, s++) {
        out.push(<line key={`cs-${s}`} x1={bodyLeftX} y1={y} x2={bodyRightX} y2={y} stroke={theme.lineHex} strokeWidth={sw} />);
      }
      return out;
    }

    return out;
  }, [
    layout,
    lineSpacingMm,
    marginLine,
    gridSpacingMm,
    dotSpacingMm,
    isoSpacingMm,
    dividerSvgY,
    bodyBottomSvgY,
    bodyLeftX,
    bodyRightX,
    bodyW,
    bodyH,
    theme,
    dims.widthPt,
    dims.heightPt,
  ]);

  const titleFontSize = Math.max(15, Math.min(54, metrics.headerHeight * 0.48));
  const titleBaselineY = dividerSvgY * 0.62;

  return (
    <div className="w-full flex items-center justify-center">
      <svg
        data-testid="blank-pdf-live-preview"
        viewBox={`0 0 ${dims.widthPt} ${dims.heightPt}`}
        className="w-full max-h-[430px] rounded-xl shadow-lg border border-[#D4D4D8] dark:border-[#222226] transition-all duration-200"
        style={{
          maxWidth: orientation === 'landscape' ? '440px' : '310px',
          backgroundColor: theme.bgHex,
        }}
        role="img"
        aria-label={`معاينة صفحة ${sizeKey} بتخطيط ${LAYOUT_OPTIONS.find((l) => l.id === layout)?.label || ''}`}
      >
        <rect x={0} y={0} width={dims.widthPt} height={dims.heightPt} fill={theme.bgHex} />

        {includeHeader && (
          <>
            {/* Signature Centered Calligraphic Header: Ahmed's Paper © */}
            <text
              x={dims.widthPt / 2}
              y={titleBaselineY}
              textAnchor="middle"
              direction="ltr"
              fill={theme.titleHex}
              style={{
                fontFamily: '"Marck Script", "Dancing Script", cursive',
                fontSize: `${titleFontSize}px`,
                fontWeight: 400,
              }}
            >
              Ahmed&apos;s Paper
              <tspan
                dx={titleFontSize * 0.14}
                dy={-titleFontSize * 0.16}
                style={{
                  fontFamily: '"Cairo", system-ui, sans-serif',
                  fontSize: `${titleFontSize * 0.36}px`,
                  fontWeight: 500,
                }}
              >
                ©
              </tspan>
            </text>

            {/* Crisp Full-Width Horizontal Divider Line underneath Header */}
            <line
              x1={metrics.sidePad}
              y1={dividerSvgY}
              x2={dims.widthPt - metrics.sidePad}
              y2={dividerSvgY}
              stroke={theme.dividerHex}
              strokeWidth={metrics.dividerThickness}
            />
          </>
        )}

        {/* Active Vector Layout strictly below the divider line */}
        {elements}
      </svg>
    </div>
  );
}

export function BlankPdfCreatorTool({
  onContinueInTool,
  onSendToSplitter,
  onNotify,
  onLogActivity,
  settings,
}) {
  const { lang, t } = useI18n();
  const isEn = lang === 'en';
  const tool = getToolById('blank-pdf');
  const { saveGeneratedOutput } = useSaveGeneratedDocument();

  const [sizeCategory, setSizeCategory] = useState('A'); // 'A' | 'B' | 'CUSTOM'
  const [sizeKey, setSizeKey] = useState(
    settings?.defaultPaperSize === 'A3' ? 'A3' : 'A4'
  );
  const [customWidthMm, setCustomWidthMm] = useState(210);
  const [customHeightMm, setCustomHeightMm] = useState(297);
  const [orientation, setOrientation] = useState('portrait');
  const [pageCount, setPageCount] = useState(10);

  const [layout, setLayout] = useState('ruled');
  const [paperTheme, setPaperTheme] = useState('white');
  const [lineColor, setLineColor] = useState('default');
  const [marginSize, setMarginSize] = useState('standard');
  const [includeHeader, setIncludeHeader] = useState(true);
  const [lineSpacingMm, setLineSpacingMm] = useState(8);
  const [marginLine, setMarginLine] = useState(
    settings?.defaultDirection === 'ltr' ? 'left' : 'right'
  );
  const [gridSpacingMm, setGridSpacingMm] = useState(5);
  const [dotSpacingMm, setDotSpacingMm] = useState(5);
  const [isoSpacingMm, setIsoSpacingMm] = useState(8);

  const [isGenerating, setIsGenerating] = useState(false);
  const [progress, setProgress] = useState({ percent: 0, label: '' });
  const [output, setOutput] = useState(null);

  const activeDims = useMemo(
    () =>
      resolvePageDimensionsPt({
        sizeKey: sizeCategory === 'CUSTOM' ? 'CUSTOM' : sizeKey,
        orientation,
        customWidthMm,
        customHeightMm,
      }),
    [sizeCategory, sizeKey, orientation, customWidthMm, customHeightMm]
  );

  const handleCategoryChange = (cat) => {
    setSizeCategory(cat);
    if (cat === 'A' && !SERIES_A_KEYS.includes(sizeKey)) {
      setSizeKey('A4');
    } else if (cat === 'B' && !SERIES_B_KEYS.includes(sizeKey)) {
      setSizeKey('B5');
    } else if (cat === 'CUSTOM') {
      setSizeKey('CUSTOM');
    }
  };

  const handleGenerate = async () => {
    setIsGenerating(true);
    setOutput(null);
    setProgress({ percent: 5, label: 'جاري تجهيز صفحات الفيكتور...' });

    try {
      const effectiveSizeKey = sizeCategory === 'CUSTOM' ? 'CUSTOM' : sizeKey;
      const res = await generateBlankRuledPdf(
        {
          sizeKey: effectiveSizeKey,
          orientation,
          customWidthMm,
          customHeightMm,
          pageCount,
          layout,
          paperTheme,
          lineColor,
          marginSize,
          includeHeader,
          lineSpacingMm,
          marginLine,
          gridSpacingMm,
          dotSpacingMm,
          isoSpacingMm,
        },
        (p) => setProgress(p)
      );

      const layoutLabel =
        LAYOUT_OPTIONS.find((l) => l.id === layout)?.label || 'مخطّط';
      const sizeLabel =
        effectiveSizeKey === 'CUSTOM'
          ? `${Math.round(res.widthMm)}x${Math.round(res.heightMm)}mm`
          : effectiveSizeKey;
      const baseName = `دفتر_${layoutLabel}_${sizeLabel}.pdf`;
      const outName = applyAutoSuffix(baseName, Boolean(settings?.autoSuffixAP));

      setOutput({
        bytes: res.bytes,
        name: outName,
        pageCount: res.outputPageCount,
        summaryText: `${layoutLabel} · مقاس ${sizeLabel} (${orientation === 'portrait' ? 'طولي' : 'عرضي'}) · ترويسة Ahmed's Paper على كل صفحة.`,
      });

      onLogActivity?.({
        toolId: 'blank-pdf',
        toolName: 'إنشاء PDF فارغ ومخطّط',
        fileName: outName,
        details: `${formatArabicPages(res.outputPageCount)} · ${layoutLabel} (${sizeLabel})`,
      });
      await saveGeneratedOutput({
        name: outName,
        bytes: res.bytes,
        pageCount: res.outputPageCount,
        docType: 'pdf',
        sourceTool: 'PDF مخطط',
      });
    } catch (err) {
      onNotify?.(getFriendlyPdfError(err), 'error');
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div className="animate-tab-fade space-y-6 pb-20 lg:pb-0" data-testid="workspace-blank-pdf">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Live Interactive Preview (Left on Desktop, Top on Mobile) */}
        <section className="lg:col-span-5 lg:order-2 rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-5 space-y-4 lg:sticky lg:top-20">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E5E7EB] dark:border-[#222226]">
            <div>
              <h2 className="text-base font-extrabold text-[#09090B] dark:text-[#FFFFFF]">
                معاينة حية للصفحة
              </h2>
              <p className="text-[11px] text-[#52525B] dark:text-[#A1A1AA] tabular-nums">
                {Math.round(activeDims.widthMm)} × {Math.round(activeDims.heightMm)} mm ·{' '}
                {orientation === 'portrait' ? 'طولي' : 'عرضي'}
              </p>
            </div>
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-[#E52521]/10 text-[#E52521]">
              <Sparkles className="w-3 h-3" />
              <span>فيكتور 100%</span>
            </span>
          </div>

          <div className="rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#000000] p-4 sm:p-6">
            <LivePagePreviewSvg
              sizeKey={sizeCategory === 'CUSTOM' ? 'CUSTOM' : sizeKey}
              orientation={orientation}
              customWidthMm={customWidthMm}
              customHeightMm={customHeightMm}
              layout={layout}
              paperTheme={paperTheme}
              lineColor={lineColor}
              marginSize={marginSize}
              includeHeader={includeHeader}
              lineSpacingMm={lineSpacingMm}
              marginLine={marginLine}
              gridSpacingMm={gridSpacingMm}
              dotSpacingMm={dotSpacingMm}
              isoSpacingMm={isoSpacingMm}
            />
          </div>

          <p className="text-[11px] text-center text-[#52525B] dark:text-[#A1A1AA]">
            تظهر ترويسة <bdi dir="ltr" className="font-bold">Ahmed&apos;s Paper ©</bdi> والخط الأفقي الفاصل تلقائياً أعلى كل صفحة.
          </p>
        </section>

        {/* Controls Panel */}
        <section className="lg:col-span-7 lg:order-1 rounded-2xl border border-[#E5E7EB] dark:border-[#222226] bg-white dark:bg-[#0D0D0F] p-5 space-y-5">
          <div className="pb-3 border-b border-[#E5E7EB] dark:border-[#222226]">
            <h1 className="text-lg font-extrabold text-[#09090B] dark:text-[#FFFFFF]">
              إعدادات الدفتر والصفحات
            </h1>
            <p className="text-xs text-[#52525B] dark:text-[#A1A1AA] mt-0.5">
              خصّص المقاس، نوع التخطيط، لون الورق وعدد الصفحات ثم صدّر ملف PDF فيكتور جاهزاً للطباعة أو التابلت
            </p>
          </div>

          {/* 1. Layout Type (7 Vector Layouts) */}
          <div className="space-y-2">
            <span className="block text-sm font-bold text-[#09090B] dark:text-[#FFFFFF]">
              نوع التخطيط
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {LAYOUT_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`layout-opt-${opt.id}`}
                  onClick={() => setLayout(opt.id)}
                  className={`px-3 py-2.5 rounded-xl border text-xs font-bold active:scale-[0.97] transition-all ${
                    layout === opt.id
                      ? 'border-[#E52521] bg-[#E52521] text-white'
                      : 'border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] text-[#09090B] dark:text-[#FFFFFF] hover:border-[#E52521]/50'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Contextual Sub-Options for Selected Layout */}
          {layout === 'ruled' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-xl bg-[#FAFAFA] dark:bg-[#141416] border border-[#E5E7EB] dark:border-[#222226]">
              <div className="space-y-2">
                <span className="block text-xs font-bold text-[#09090B] dark:text-[#FFFFFF]">
                  تباعد الأسطر
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {[6, 8, 10].map((mm) => (
                    <button
                      key={mm}
                      type="button"
                      onClick={() => setLineSpacingMm(mm)}
                      className={`py-2 rounded-lg text-xs font-bold tabular-nums transition-colors ${
                        lineSpacingMm === mm
                          ? 'bg-[#E52521] text-white'
                          : 'bg-white dark:bg-[#0D0D0F] text-[#52525B] dark:text-[#A1A1AA] border border-[#E5E7EB] dark:border-[#222226]'
                      }`}
                    >
                      <bdi dir="ltr">{mm}mm</bdi>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <span className="block text-xs font-bold text-[#09090B] dark:text-[#FFFFFF]">
                  الخط العمودي الأحمر للهامش
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { id: 'right', label: 'يمين' },
                    { id: 'left', label: 'يسار' },
                    { id: 'none', label: 'بدون' },
                  ].map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setMarginLine(m.id)}
                      className={`py-2 rounded-lg text-xs font-bold transition-colors ${
                        marginLine === m.id
                          ? 'bg-[#E52521] text-white'
                          : 'bg-white dark:bg-[#0D0D0F] text-[#52525B] dark:text-[#A1A1AA] border border-[#E5E7EB] dark:border-[#222226]'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {layout === 'grid' && (
            <div className="p-4 rounded-xl bg-[#FAFAFA] dark:bg-[#141416] border border-[#E5E7EB] dark:border-[#222226] space-y-2">
              <span className="block text-xs font-bold text-[#09090B] dark:text-[#FFFFFF]">
                مقاس المربعات
              </span>
              <div className="grid grid-cols-2 gap-2 max-w-xs">
                {[5, 10].map((mm) => (
                  <button
                    key={mm}
                    type="button"
                    onClick={() => setGridSpacingMm(mm)}
                    className={`py-2 rounded-lg text-xs font-bold tabular-nums transition-colors ${
                      gridSpacingMm === mm
                        ? 'bg-[#E52521] text-white'
                        : 'bg-white dark:bg-[#0D0D0F] text-[#52525B] dark:text-[#A1A1AA] border border-[#E5E7EB] dark:border-[#222226]'
                    }`}
                  >
                    <bdi dir="ltr">{mm}mm × {mm}mm</bdi>
                  </button>
                ))}
              </div>
            </div>
          )}

          {layout === 'dotted' && (
            <div className="p-4 rounded-xl bg-[#FAFAFA] dark:bg-[#141416] border border-[#E5E7EB] dark:border-[#222226] space-y-2">
              <span className="block text-xs font-bold text-[#09090B] dark:text-[#FFFFFF]">
                المسافة بين النقاط
              </span>
              <div className="grid grid-cols-2 gap-2 max-w-xs">
                {[5, 8].map((mm) => (
                  <button
                    key={mm}
                    type="button"
                    onClick={() => setDotSpacingMm(mm)}
                    className={`py-2 rounded-lg text-xs font-bold tabular-nums transition-colors ${
                      dotSpacingMm === mm
                        ? 'bg-[#E52521] text-white'
                        : 'bg-white dark:bg-[#0D0D0F] text-[#52525B] dark:text-[#A1A1AA] border border-[#E5E7EB] dark:border-[#222226]'
                    }`}
                  >
                    <bdi dir="ltr">{mm}mm</bdi>
                  </button>
                ))}
              </div>
            </div>
          )}

          {layout === 'isometric' && (
            <div className="p-4 rounded-xl bg-[#FAFAFA] dark:bg-[#141416] border border-[#E5E7EB] dark:border-[#222226] space-y-2">
              <span className="block text-xs font-bold text-[#09090B] dark:text-[#FFFFFF]">
                كثافة شبكة الآيزومترك (30° / 150°)
              </span>
              <div className="grid grid-cols-3 gap-2 max-w-sm">
                {[6, 8, 12].map((mm) => (
                  <button
                    key={mm}
                    type="button"
                    onClick={() => setIsoSpacingMm(mm)}
                    className={`py-2 rounded-lg text-xs font-bold tabular-nums transition-colors ${
                      isoSpacingMm === mm
                        ? 'bg-[#E52521] text-white'
                        : 'bg-white dark:bg-[#0D0D0F] text-[#52525B] dark:text-[#A1A1AA] border border-[#E5E7EB] dark:border-[#222226]'
                    }`}
                  >
                    <bdi dir="ltr">{mm}mm</bdi>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 2. Page Size (ISO A0-A5, B0-B5, Custom) */}
          <div className="space-y-3 pt-2 border-t border-[#E5E7EB] dark:border-[#222226]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-bold text-[#09090B] dark:text-[#FFFFFF]">
                مقاس الصفحة
              </span>
              <div className="inline-flex rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] p-1">
                {[
                  { id: 'A', label: 'مجموعة A' },
                  { id: 'B', label: 'مجموعة B' },
                  { id: 'CUSTOM', label: 'مقاس مخصص' },
                ].map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    data-testid={`size-cat-${cat.id}`}
                    onClick={() => handleCategoryChange(cat.id)}
                    className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors ${
                      sizeCategory === cat.id
                        ? 'bg-[#E52521] text-white'
                        : 'text-[#52525B] dark:text-[#A1A1AA]'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
            </div>

            {sizeCategory === 'CUSTOM' ? (
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                    العرض (mm)
                  </span>
                  <input
                    type="number"
                    min={50}
                    max={2000}
                    value={customWidthMm}
                    onChange={(e) => setCustomWidthMm(Number(e.target.value) || 210)}
                    className="w-full px-3 py-2 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] text-sm font-bold text-[#09090B] dark:text-[#FFFFFF] tabular-nums"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-xs font-semibold text-[#52525B] dark:text-[#A1A1AA]">
                    الارتفاع (mm)
                  </span>
                  <input
                    type="number"
                    min={50}
                    max={2000}
                    value={customHeightMm}
                    onChange={(e) => setCustomHeightMm(Number(e.target.value) || 297)}
                    className="w-full px-3 py-2 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] text-sm font-bold text-[#09090B] dark:text-[#FFFFFF] tabular-nums"
                  />
                </label>
              </div>
            ) : (
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                {(sizeCategory === 'A' ? SERIES_A_KEYS : SERIES_B_KEYS).map((k) => {
                  const info = ISO_PAPER_SIZES[k];
                  return (
                    <button
                      key={k}
                      type="button"
                      data-testid={`paper-size-${k}`}
                      onClick={() => setSizeKey(k)}
                      className={`py-2 px-2 rounded-xl border text-center transition-colors ${
                        sizeKey === k
                          ? 'border-[#E52521] bg-[#E52521] text-white'
                          : 'border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] text-[#09090B] dark:text-[#FFFFFF] hover:border-[#E52521]/50'
                      }`}
                    >
                      <span className="block text-xs font-extrabold">{k}</span>
                      <span
                        dir="ltr"
                        className={`block text-[10px] tabular-nums ${
                          sizeKey === k ? 'text-white/85' : 'text-[#52525B] dark:text-[#A1A1AA]'
                        }`}
                      >
                        {info.widthMm}×{info.heightMm}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* 3. Orientation & Page Count */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[#E5E7EB] dark:border-[#222226]">
            <div className="space-y-2">
              <span className="block text-sm font-bold text-[#09090B] dark:text-[#FFFFFF]">
                اتجاه الصفحة
              </span>
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#FAFAFA] dark:bg-[#141416] border border-[#E5E7EB] dark:border-[#222226]">
                {[
                  { id: 'portrait', label: 'طولي' },
                  { id: 'landscape', label: 'عرضي' },
                ].map((ori) => (
                  <button
                    key={ori.id}
                    type="button"
                    data-testid={`orientation-${ori.id}`}
                    onClick={() => setOrientation(ori.id)}
                    className={`py-2 rounded-lg text-xs font-bold transition-colors ${
                      orientation === ori.id
                        ? 'bg-[#E52521] text-white'
                        : 'text-[#52525B] dark:text-[#A1A1AA]'
                    }`}
                  >
                    {ori.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="blank-page-count"
                  className="text-sm font-bold text-[#09090B] dark:text-[#FFFFFF]"
                >
                  عدد الصفحات (1 – 200)
                </label>
                <span className="text-xs font-extrabold text-[#E52521] tabular-nums">
                  {formatArabicPages(pageCount)}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <input
                  id="blank-page-count"
                  type="number"
                  min={1}
                  max={200}
                  value={pageCount}
                  onChange={(e) => {
                    const n = parseInt(e.target.value, 10);
                    setPageCount(Number.isNaN(n) ? 1 : Math.max(1, Math.min(200, n)));
                  }}
                  className="w-24 px-3 py-2 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] text-sm font-bold text-[#09090B] dark:text-[#FFFFFF] tabular-nums"
                />
                <div className="flex items-center gap-1 flex-wrap">
                  {[5, 10, 30, 50].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setPageCount(preset)}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-bold tabular-nums border transition-colors ${
                        pageCount === preset
                          ? 'border-[#E52521] bg-[#E52521]/10 text-[#E52521]'
                          : 'border-[#E5E7EB] dark:border-[#222226] text-[#52525B] dark:text-[#A1A1AA]'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* 4. Paper Color (3 Themes) */}
          <div className="space-y-2 pt-2 border-t border-[#E5E7EB] dark:border-[#222226]">
            <span className="block text-sm font-bold text-[#09090B] dark:text-[#FFFFFF]">
              لون الورق
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {Object.values(PAPER_THEMES).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  data-testid={`paper-theme-${t.id}`}
                  onClick={() => setPaperTheme(t.id)}
                  className={`flex items-center gap-2.5 p-3 rounded-xl border text-right transition-all ${
                    paperTheme === t.id
                      ? 'border-[#E52521] bg-[#E52521]/10'
                      : 'border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] hover:border-[#E52521]/40'
                  }`}
                >
                  <span
                    className="w-6 h-6 rounded-full border border-[#D4D4D8] dark:border-[#3F3F46] shrink-0 shadow-xs"
                    style={{ backgroundColor: t.bgHex }}
                  />
                  <span className="text-xs font-bold text-[#09090B] dark:text-[#FFFFFF] leading-tight">
                    {t.label}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* 5. V2.5 Line Color, Margin Size & Header Toggle */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[#E5E7EB] dark:border-[#222226]">
            <div className="space-y-2">
              <span className="block text-sm font-bold text-[#09090B] dark:text-[#FFFFFF]">
                {t('blankLineColor')}
              </span>
              <div className="flex items-center gap-2 flex-wrap">
                {Object.values(LINE_COLOR_PRESETS).map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    data-testid={`line-color-${preset.id}`}
                    onClick={() => setLineColor(preset.id)}
                    title={isEn ? preset.labelEn : preset.label}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-bold transition-all ${
                      lineColor === preset.id
                        ? 'border-[#E52521] bg-[#E52521]/10 text-[#09090B] dark:text-white'
                        : 'border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] text-[#52525B] dark:text-[#A1A1AA]'
                    }`}
                  >
                    <span
                      className="w-3.5 h-3.5 rounded-full border border-black/20 shrink-0"
                      style={{ backgroundColor: preset.hex || '#A1A1AA' }}
                    />
                    <span>{isEn ? preset.labelEn.split(' ')[0] : preset.label.split(' ')[0]}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <span className="block text-sm font-bold text-[#09090B] dark:text-[#FFFFFF]">
                {t('blankMarginSize')}
              </span>
              <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#FAFAFA] dark:bg-[#141416] border border-[#E5E7EB] dark:border-[#222226]">
                {Object.values(MARGIN_PRESETS).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    data-testid={`margin-size-${m.id}`}
                    onClick={() => setMarginSize(m.id)}
                    className={`py-2 rounded-lg text-xs font-bold transition-colors ${
                      marginSize === m.id
                        ? 'bg-[#E52521] text-white'
                        : 'text-[#52525B] dark:text-[#A1A1AA]'
                    }`}
                  >
                    {isEn ? m.labelEn : m.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-[#E5E7EB] dark:border-[#222226] bg-[#FAFAFA] dark:bg-[#141416] cursor-pointer">
            <span className="text-xs sm:text-sm font-bold text-[#09090B] dark:text-white">
              {t('blankHeaderToggle')}
            </span>
            <input
              type="checkbox"
              checked={includeHeader}
              onChange={(e) => setIncludeHeader(e.target.checked)}
              data-testid="blank-header-toggle"
              className="w-4 h-4 accent-[#E52521]"
            />
          </label>

          {/* Desktop Primary CTA */}
          <button
            type="button"
            onClick={handleGenerate}
            disabled={isGenerating}
            data-testid="generate-blank-pdf-btn"
            className="hidden lg:inline-flex w-full items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-[#E52521] text-white text-sm sm:text-base font-bold hover:bg-[#C81E1A] active:scale-[0.98] disabled:opacity-45 transition-all"
          >
            <FilePlus2 className="w-5 h-5" />
            <span>{isGenerating ? 'جاري إنشاء الملف...' : 'إنشاء وتحميل ملف PDF الآن'}</span>
          </button>
        </section>
      </div>

      {isGenerating && <ProgressBar percent={progress.percent} label={progress.label} />}

      {output && (
        <OutputActionsBar
          fileName={output.name}
          bytes={output.bytes}
          pageCount={output.pageCount}
          summaryText={output.summaryText}
          alreadySavedToDownloads
          onDownload={() => downloadBytesDirect(output.bytes, output.name)}
          onContinueInTool={onContinueInTool}
          onSendToSplitter={() => onSendToSplitter?.(output.bytes, output.name)}
          currentToolId="blank-pdf"
        />
      )}

      <ToolInfoAccordion tool={tool} />

      {/* V3.0 Part 3B — Sticky Non-Clipped Mobile Action Footer */}
      <StickyActionFooter className="lg:hidden" testId="blank-pdf-sticky-footer">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleGenerate}
            disabled={isGenerating}
            data-testid="blank-pdf-mobile-generate-btn"
            className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-[#E52521] text-white text-sm font-bold hover:bg-[#C81E1A] active:scale-[0.97] disabled:opacity-45 transition-all"
          >
            <FilePlus2 className="w-4 h-4 shrink-0" />
            <span>{isGenerating ? 'جاري إنشاء الملف...' : 'إنشاء وتحميل PDF'}</span>
          </button>
          {output && (
            <button
              type="button"
              onClick={() => downloadBytesDirect(output.bytes, output.name)}
              data-testid="blank-pdf-mobile-download-btn"
              className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-3 rounded-xl bg-[#09090B] dark:bg-white text-white dark:text-[#09090B] text-sm font-extrabold active:scale-[0.97] transition-all shrink-0"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>{t('download')}</span>
            </button>
          )}
        </div>
      </StickyActionFooter>
    </div>
  );
}
