import React from 'react';
import { sanitizePptxDisplayText } from '../../utils/pptxParser.js';

const ARABIC_CHAR_RE = /[\u0600-\u06FF]/;

function isDarkHexColor(hex) {
  if (typeof hex !== 'string') return false;
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b < 128;
}

function HighlightedText({ text, queryLower }) {
  const safe = sanitizePptxDisplayText(text);
  if (!queryLower || !safe) return safe;
  const lower = safe.toLowerCase();
  if (!lower.includes(queryLower)) return safe;
  const parts = [];
  let idx = 0;
  let key = 0;
  while (idx < safe.length) {
    const hit = lower.indexOf(queryLower, idx);
    if (hit === -1) {
      parts.push(safe.slice(idx));
      break;
    }
    if (hit > idx) parts.push(safe.slice(idx, hit));
    parts.push(
      <mark key={key++} className="bg-[#E52521]/40 text-inherit rounded-xs px-0.5">
        {safe.slice(hit, hit + queryLower.length)}
      </mark>
    );
    idx = hit + queryLower.length;
  }
  return parts;
}

function SlideParagraph({
  para,
  fallbackColor,
  defaultBasePx,
  isTitle = false,
  queryLower = '',
  compact = false,
}) {
  const paraHasArabic = para.isArabic || ARABIC_CHAR_RE.test(para.plainText || '');
  return (
    <p
      dir={para.isRtl || paraHasArabic ? 'rtl' : 'ltr'}
      style={{
        textAlign: para.align,
        unicodeBidi: 'plaintext',
        lineHeight: 1.25,
        letterSpacing: 'normal',
        wordBreak: 'break-word',
        overflowWrap: 'anywhere',
      }}
      className={`m-0 ${isTitle ? 'font-extrabold' : 'font-normal'}`}
    >
      {para.hasBullet && <span className="me-1.5">{para.bulletChar || '•'}</span>}
      {para.runs.map((run, rIdx) => {
        if (run.text === '\n') return <br key={rIdx} />;
        const runHasArabic = ARABIC_CHAR_RE.test(run.text || '');
        const rawPx = run.fontSizePt ? run.fontSizePt * (96 / 72) : defaultBasePx;
        const compensatedPx = compact
          ? Math.max(10, Math.round(rawPx * 0.88 * 10) / 10)
          : Math.max(10, Math.round(rawPx * 0.9 * 10) / 10);
        return (
          <span
            key={rIdx}
            dir={runHasArabic ? 'rtl' : undefined}
            style={{
              unicodeBidi: 'plaintext',
              lineHeight: 1.25,
              letterSpacing: 'normal',
              wordBreak: 'break-word',
              color: run.color || fallbackColor,
              fontWeight: run.bold ? 800 : isTitle ? 700 : undefined,
              fontStyle: run.italic ? 'italic' : undefined,
              textDecoration: run.underline ? 'underline' : undefined,
              fontSize: `${compensatedPx}px`,
            }}
          >
            <HighlightedText text={run.text} queryLower={queryLower} />
          </span>
        );
      })}
    </p>
  );
}

/**
 * Shared Pure 16:9 (or Native Aspect) Slide Renderer
 * Used identically by both the interactive PPTX Viewer and the High-DPI Visual PDF Exporter.
 */
export function PptxSlideContent({
  slide,
  slideNumber,
  searchQuery = '',
  showSlideNumberChip = true,
}) {
  if (!slide) return null;
  const queryLower = String(searchQuery || '').trim().toLowerCase();

  return (
    <div
      dir="ltr"
      className="relative w-full h-full overflow-hidden"
      style={{
        backgroundColor: slide.backgroundColor || '#FFFFFF',
        backgroundImage: slide.backgroundImageUrl
          ? `url("${slide.backgroundImageUrl}")`
          : slide.backgroundGradient || undefined,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
      }}
    >
      {slide.elements.map((el, idx) => {
        const boxStyle = {
          position: 'absolute',
          left: `${el.box.xPct}%`,
          top: `${el.box.yPct}%`,
          width: `${el.box.wPct}%`,
          height: `${el.box.hPct}%`,
          zIndex: idx,
          transform: el.box.rotDeg ? `rotate(${el.box.rotDeg}deg)` : undefined,
        };

        if (el.type === 'image') {
          return (
            <img
              key={`img-${idx}`}
              src={el.src}
              alt=""
              draggable={false}
              style={boxStyle}
              className="object-contain pointer-events-none select-none"
            />
          );
        }

        if (el.type === 'table') {
          return (
            <div
              key={`tbl-${idx}`}
              data-testid={`pptx-table-${slideNumber}-${idx}`}
              style={{
                ...boxStyle,
                height: 'auto',
                minHeight: `${el.box.hPct}%`,
                overflow: 'visible',
              }}
              className="rounded-md"
            >
              <table
                dir={el.isRtl ? 'rtl' : 'ltr'}
                style={{
                  width: '100%',
                  borderCollapse: 'collapse',
                  tableLayout: el.colWidthsPct?.length ? 'fixed' : 'auto',
                  backgroundColor: '#FFFFFF',
                  color: '#111827',
                }}
              >
                {Array.isArray(el.colWidthsPct) && el.colWidthsPct.length > 0 && (
                  <colgroup>
                    {el.colWidthsPct.map((wPct, cIdx) => (
                      <col key={cIdx} style={{ width: `${wPct}%` }} />
                    ))}
                  </colgroup>
                )}
                <tbody>
                  {el.rows.map((row, rIdx) => {
                    const rowCells = Array.isArray(row) ? row : row.cells || [];
                    const rowH = !Array.isArray(row) && row.heightPx ? row.heightPx : undefined;
                    return (
                      <tr key={rIdx} style={{ height: rowH ? `${rowH}px` : undefined }}>
                        {rowCells.map((cell, cIdx) => {
                          const cellObj =
                            typeof cell === 'string'
                              ? {
                                  text: cell,
                                  paragraphs: [],
                                  colSpan: 1,
                                  rowSpan: 1,
                                  bgColor: rIdx === 0 ? '#E2E8F0' : '#FFFFFF',
                                  borderColor: '#CBD5E1',
                                  verticalAlign: 'top',
                                }
                              : cell;
                          const darkCell = isDarkHexColor(cellObj.bgColor);
                          const cellFallbackColor = darkCell ? '#FFFFFF' : '#111827';
                          return (
                            <td
                              key={cIdx}
                              colSpan={cellObj.colSpan > 1 ? cellObj.colSpan : undefined}
                              rowSpan={cellObj.rowSpan > 1 ? cellObj.rowSpan : undefined}
                              dir="auto"
                              style={{
                                backgroundColor: cellObj.bgColor || '#FFFFFF',
                                border: `1px solid ${cellObj.borderColor || '#CBD5E1'}`,
                                verticalAlign: cellObj.verticalAlign || 'top',
                                padding: '6px 9px',
                                wordBreak: 'break-word',
                                overflowWrap: 'anywhere',
                                fontWeight: el.firstRow && rIdx === 0 ? 700 : 400,
                                fontSize: '14px',
                                color: cellFallbackColor,
                              }}
                            >
                              {cellObj.paragraphs && cellObj.paragraphs.length > 0 ? (
                                <div className="flex flex-col gap-0.5">
                                  {cellObj.paragraphs.map((p, pIdx) => (
                                    <SlideParagraph
                                      key={pIdx}
                                      para={p}
                                      fallbackColor={cellFallbackColor}
                                      defaultBasePx={14}
                                      isTitle={el.firstRow && rIdx === 0}
                                      queryLower={queryLower}
                                      compact
                                    />
                                  ))}
                                </div>
                              ) : (
                                <span
                                  dir="auto"
                                  style={{
                                    unicodeBidi: 'plaintext',
                                    lineHeight: 1.25,
                                    display: 'block',
                                  }}
                                >
                                  <HighlightedText text={cellObj.text} queryLower={queryLower} />
                                </span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          );
        }

        if (el.type === 'text') {
          const darkSurface = isDarkHexColor(el.fillColor || slide.backgroundColor);
          const fallbackTextColor = darkSurface ? '#FFFFFF' : el.isTitle ? '#111827' : '#18181B';
          const defaultBasePx = el.isTitle
            ? el.placeholderType === 'subtitle'
              ? 20
              : 30
            : 18;
          return (
            <div
              key={`txt-${idx}`}
              data-testid={`pptx-text-box-${slideNumber}-${idx}`}
              style={{
                position: 'absolute',
                left: `${el.box.xPct}%`,
                top: `${el.box.yPct}%`,
                width: `${el.box.wPct}%`,
                minHeight: `${el.box.hPct}%`,
                overflow: 'visible',
                zIndex: idx,
                backgroundColor: el.fillColor || 'transparent',
                backgroundImage: el.gradientCss || undefined,
                border: el.borderColor
                  ? `${el.borderWidthPx || 1}px solid ${el.borderColor}`
                  : undefined,
                justifyContent: el.verticalAlign || 'flex-start',
                transform: el.box.rotDeg ? `rotate(${el.box.rotDeg}deg)` : undefined,
              }}
              className="px-2.5 py-1.5 rounded-lg flex flex-col gap-1"
            >
              {el.paragraphs.map((para, pIdx) => (
                <SlideParagraph
                  key={pIdx}
                  para={para}
                  fallbackColor={fallbackTextColor}
                  defaultBasePx={defaultBasePx}
                  isTitle={el.isTitle}
                  queryLower={queryLower}
                />
              ))}
            </div>
          );
        }

        return null;
      })}

      {showSlideNumberChip && (
        <span
          dir="ltr"
          className="absolute bottom-2 right-3 px-2 py-0.5 rounded-md bg-black/55 text-white text-[10px] font-mono font-bold backdrop-blur-xs"
        >
          {slideNumber}
        </span>
      )}
    </div>
  );
}
