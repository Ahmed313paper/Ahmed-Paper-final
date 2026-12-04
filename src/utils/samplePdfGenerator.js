import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

/**
 * Generates a real, multi-page vector PDF with crisp typography and diagrams
 * 100% locally in-browser so users can test the Focus PDF Reader immediately.
 */
export async function createFocusReaderSamplePdf() {
  const doc = await PDFDocument.create();
  doc.setTitle("Ahmed's Paper V2.6 — Focus Reader Guide");
  doc.setAuthor("Ahmed's Paper Studio");

  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);

  const pages = [
    {
      chapter: '01 · FLOATING PAPER ON PURE OLED',
      title: "Welcome to Ahmed's Paper V2.6",
      subtitle: 'A distraction-free, client-side PDF library and Focus Reader.',
      paragraphs: [
        'Every document you import, scan, or generate stays 100% private inside your local IndexedDB File Vault. Nothing is ever uploaded to any cloud server.',
        'Scroll smoothly through 200+ page textbooks with lazy high-DPI rendering, automatic last-read page memory, and instant switching between open multi-tab documents.',
        'Try selecting any sentence on this page to reveal the floating Reading-Mode Highlight Pill: apply Yellow, Crimson, or Green highlights, copy text, or attach a quick study note.',
      ],
      accentCardTitle: 'Quick Tip · Smart OLED Dark Mode',
      accentCardBody:
        'Open the Paper Tone selector in the bottom floating dock to switch between Original, Warm Sepia, Soft Dim, and Smart OLED Dark mode for late-night reading.',
    },
    {
      chapter: '02 · STUDY WORKFLOW & HIGHLIGHTS',
      title: 'Instant Search, Bookmarks & Notes',
      subtitle: 'Built for university lectures, engineering sheets, and research papers.',
      paragraphs: [
        'Tap the Search icon in the floating bottom dock to search across every page of your PDF with live crimson match highlighting and instant Next/Previous navigation.',
        'Bookmark important exam chapters with a single tap on the crimson ribbon icon. All bookmarks, highlights, and notes are saved per file automatically.',
        'Need to print dark lecture slides without wasting ink? Open the Quick Actions sheet and send this document straight to the Ink-Saving Print Studio.',
      ],
      accentCardTitle: 'Keyboard & Touch Ergonomics',
      accentCardBody:
        'Tap the center of any page to toggle immersive full-screen mode. Use pinch-to-zoom on mobile or Ctrl + Scroll on desktop for razor-sharp vector clarity.',
    },
    {
      chapter: '03 · COMPLETE LOCAL PDF STUDIO',
      title: 'Eight Client-Side Power Tools',
      subtitle: 'Switch to the Actions tab anytime for full document processing.',
      paragraphs: [
        '1. Smart Document Scanner: 4-corner perspective correction, precision magnifier loupe, Magic Color & Crisp B&W filters, and unified A4 PDF export.',
        '2. Office Converter: Convert Word (.docx) and Excel (.xlsx) to PDF, or export PDF pages into Exact-Layout Word and PowerPoint slides completely offline.',
        '3. Architectural 1:1 Sheet Slicer: Split large ISO A0-B5 blueprints onto A4 or A3 tiles at exact 1:1 vector scale with zero loss of CAD precision.',
      ],
      accentCardTitle: 'File-First Native Architecture',
      accentCardBody:
        'Star your most important PDF files on the Home screen to keep them in Favorites, and pin your most-used PDF tools inside the Actions tab.',
    },
    {
      chapter: '04 · PRIVACY & OFFLINE PERFORMANCE',
      title: '100% Private Local Processing',
      subtitle: 'Zero server uploads. Zero page limits. Ready offline.',
      paragraphs: [
        'Whether running as a desktop web studio, a Progressive Web App, or an installed Android app, your documents remain strictly in your device memory and local storage.',
        'You can inspect local storage usage or clear cached files anytime under Account -> Local Storage, while keeping your preferences synced if you choose Google Sign-In.',
        'Thank you for studying and creating with Ahmed\'s Paper V2.6.',
      ],
      accentCardTitle: 'Ready for Your Own Files',
      accentCardBody:
        'Return to the Home screen and tap Import PDF or the center crimson + button to add your own textbooks, lecture notes, or camera scans.',
    },
  ];

  const pageW = 595.28; // A4 width pt
  const pageH = 841.89; // A4 height pt

  pages.forEach((p, idx) => {
    const page = doc.addPage([pageW, pageH]);

    // Crisp white paper background
    page.drawRectangle({
      x: 0,
      y: 0,
      width: pageW,
      height: pageH,
      color: rgb(1, 1, 1),
    });

    // Subtle top crimson rule
    page.drawRectangle({
      x: 48,
      y: pageH - 54,
      width: pageW - 96,
      height: 2,
      color: rgb(0.898, 0.145, 0.129),
    });

    // Header label
    page.drawText("AHMED'S PAPER V2.6", {
      x: 48,
      y: pageH - 42,
      size: 9,
      font: fontBold,
      color: rgb(0.32, 0.32, 0.36),
    });
    page.drawText(`Page ${idx + 1} of ${pages.length}`, {
      x: pageW - 104,
      y: pageH - 42,
      size: 9,
      font: fontRegular,
      color: rgb(0.45, 0.45, 0.5),
    });

    // Chapter kicker
    page.drawText(p.chapter, {
      x: 48,
      y: pageH - 100,
      size: 10,
      font: fontBold,
      color: rgb(0.898, 0.145, 0.129),
    });

    // Main title
    page.drawText(p.title, {
      x: 48,
      y: pageH - 134,
      size: 24,
      font: fontBold,
      color: rgb(0.06, 0.06, 0.08),
    });

    // Subtitle
    page.drawText(p.subtitle, {
      x: 48,
      y: pageH - 160,
      size: 12,
      font: fontRegular,
      color: rgb(0.36, 0.36, 0.42),
    });

    // Body paragraphs with simple word-wrapping
    let cursorY = pageH - 210;
    const maxWidth = pageW - 96;

    const drawWrapped = (text, size, font, color, lineGap = 19) => {
      const words = text.split(' ');
      let line = '';
      for (const word of words) {
        const candidate = line ? `${line} ${word}` : word;
        if (font.widthOfTextAtSize(candidate, size) > maxWidth && line) {
          page.drawText(line, { x: 48, y: cursorY, size, font, color });
          cursorY -= lineGap;
          line = word;
        } else {
          line = candidate;
        }
      }
      if (line) {
        page.drawText(line, { x: 48, y: cursorY, size, font, color });
        cursorY -= lineGap;
      }
    };

    for (const para of p.paragraphs) {
      drawWrapped(para, 12, fontRegular, rgb(0.14, 0.14, 0.18), 20);
      cursorY -= 16;
    }

    // Visual diagram / color chart block (demonstrates Smart OLED Dark hue-preservation!)
    const chartY = cursorY - 120;
    page.drawRectangle({
      x: 48,
      y: chartY,
      width: maxWidth,
      height: 104,
      color: rgb(0.97, 0.97, 0.98),
      borderColor: rgb(0.88, 0.88, 0.91),
      borderWidth: 1,
    });
    page.drawRectangle({
      x: 64,
      y: chartY + 62,
      width: 14,
      height: 14,
      color: rgb(0.898, 0.145, 0.129),
    });
    page.drawText(p.accentCardTitle, {
      x: 86,
      y: chartY + 65,
      size: 11,
      font: fontBold,
      color: rgb(0.08, 0.08, 0.1),
    });

    let cardY = chartY + 42;
    const cardWords = p.accentCardBody.split(' ');
    let cardLine = '';
    for (const w of cardWords) {
      const cand = cardLine ? `${cardLine} ${w}` : w;
      if (fontRegular.widthOfTextAtSize(cand, 10.5) > maxWidth - 36 && cardLine) {
        page.drawText(cardLine, {
          x: 64,
          y: cardY,
          size: 10.5,
          font: fontRegular,
          color: rgb(0.3, 0.3, 0.35),
        });
        cardY -= 16;
        cardLine = w;
      } else {
        cardLine = cand;
      }
    }
    if (cardLine) {
      page.drawText(cardLine, {
        x: 64,
        y: cardY,
        size: 10.5,
        font: fontRegular,
        color: rgb(0.3, 0.3, 0.35),
      });
    }

    // Footer
    page.drawText("Ahmed's Paper © · 100% Client-Side PDF Studio", {
      x: 48,
      y: 36,
      size: 9,
      font: fontRegular,
      color: rgb(0.55, 0.55, 0.6),
    });
  });

  const bytes = await doc.save();
  return {
    bytes,
    name: 'Ahmeds_Paper_V2.6_Focus_Guide.pdf',
    pageCount: pages.length,
  };
}
