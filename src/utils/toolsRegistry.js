import {
  Files,
  Grid3x3,
  ImagePlus,
  FilePlus2,
  ScanLine,
  FileSpreadsheet,
  ShieldCheck,
  Columns2,
  Printer,
} from 'lucide-react';
import { APP_SEMVER, APP_VERSION_BADGE } from './versionUtils.js';

export const APP_ICON_URL = './app-icon.png?v=3.2';
export const APP_VERSION = APP_VERSION_BADGE;
export const APP_VERSION_SEMVER = APP_SEMVER;

/**
 * Dedicated Scanner definition (accessible exclusively from the bottom "الماسح" tab,
 * NOT duplicated inside the 8-tool "الإجراءات" Actions grid).
 */
export const SCANNER_TOOL_DEF = {
  id: 'smart-scanner',
  title: 'الماسح الضوئي الذكي',
  titleEn: 'Smart Document Scanner',
  shortTitle: 'ماسح ضوئي',
  shortTitleEn: 'Smart Scanner',
  shortDesc: 'مسح وتصحيح المنظور',
  shortDescEn: 'Camera scan & crop',
  description: 'مسح المستندات بالكاميرا أو الصور مع قص رباعي الزوايا، تدوير 90°، و3 فلاتر عملية سريعة',
  descriptionEn: 'Lightweight scanner with 4-corner perspective crop, 90° rotation, and 3 crisp filters',
  icon: ScanLine,
  acceptsPdfQuickOpen: false,
  guide: {
    whatItDoes:
      'تحوّل كاميرا هاتفك أو صور معرضك إلى ماسح ضوئي سريع وخفيف بالكامل داخل المتصفح: قص رباعي الزوايا لتصحيح المنظور المائل، تدوير 90°، و3 فلاتر عملية (أصلي، توضيح الوثيقة، أبيض وأسود للطباعة) مع حفظ مباشر وفتح فوري في القارئ.',
    whenNeeded:
      'عند تصوير أوراق المحاضرات والسبورة والعقود والكتب بالهاتف وتريد تحويلها إلى مستند PDF مسطّح ونظيف جاهز للطباعة أو المذاكرة فوراً.',
    steps: [
      'التقط صورة بالكاميرا أو ارفع عدة صور من المعرض مباشرة.',
      'اضبط الزوايا الأربع الحمراء لتصحيح ميلان الورقة واختر أحد الفلاتر الثلاثة (أصلي، توضيح الوثيقة، أو أبيض وأسود للطباعة).',
      'اضغط «تصدير كملف PDF موحّد» ليُحفظ تلقائياً في التحميلات ويُفتح فوراً في القارئ.',
    ],
  },
  guideEn: {
    whatItDoes:
      'Turns your camera or photo gallery into a fast, lightweight document scanner: 4-corner perspective flattening, 90° rotation, 3 practical filters (Original, Document Enhance, B&W Print), and instant save-and-open in the Reader.',
    whenNeeded:
      'Ideal whenever you photograph lecture notes, whiteboards, books, or paperwork and need flat, crisp print-ready PDFs.',
    steps: [
      'Capture pages with your camera or batch-import multiple images from your gallery.',
      'Drag the 4 red corners to frame the document and choose Original, Document Enhance, or B&W Print.',
      'Export as one unified A4 PDF — saved automatically to Downloads and opened right in the Reader.',
    ],
  },
};

export const V2_TOOLS = [
  {
    id: 'office-converter',
    title: 'محوّل أوفيس ↔ PDF',
    titleEn: 'Office ↔ PDF Converter',
    shortTitle: 'تحويل أوفيس',
    shortTitleEn: 'Office ↔ PDF',
    shortDesc: 'Word و Excel و PPT',
    shortDescEn: 'Word, Excel & PPT',
    description: 'تحويل Word و Excel إلى PDF، وتحويل PDF إلى Word (.docx) و PowerPoint (.pptx) محلياً',
    descriptionEn: 'Convert Word & Excel to PDF, and PDF to Word (.docx) or PowerPoint (.pptx) locally',
    icon: FileSpreadsheet,
    acceptsPdfQuickOpen: true,
    isNew: true,
    guide: {
      whatItDoes:
        'مساحة تحويل أوفيس متكاملة تعمل محلياً 100% بدون خوادم: تحويل ملفات Word (.docx) وجداول Excel (.xlsx/.csv) إلى PDF مع معاينة حية ودعم تام للعربية RTL، وتحويل PDF إلى Word بوضعين (الحفاظ التام على التنسيق أو نص قابل للتعديل)، وتحويل PDF إلى شرائح PowerPoint (.pptx).',
      whenNeeded:
        'عندما تريد تسليم بحث Word أو جدول Excel كملف PDF منسّق، أو تحويل ملزمة PDF إلى مستند Word أو عرض PowerPoint بدون رفع ملفاتك لأي موقع خارجي.',
      steps: [
        'اختر نوع التحويل من التبويبات العلوية (Word/Excel → PDF أو PDF → Word أو PDF → PowerPoint).',
        'ارفع ملفك من جهازك واختر وضع التحويل المناسب (مثل وضع الحفاظ التام على التنسيق للنصوص العربية والجداول).',
        'اضغط زر التحويل لتحميل الملف الناتج فوراً بخصوصية كاملة على جهازك.',
      ],
    },
    guideEn: {
      whatItDoes:
        'A 100% client-side Office suite converter: convert Word (.docx) and Excel (.xlsx/.csv) into crisp A4 PDFs with live RTL/LTR preview, convert PDF to Word (.docx) in Exact Layout or Editable Text mode, and convert PDF pages into PowerPoint (.pptx) slides.',
      whenNeeded:
        'Whenever you need to submit Word/Excel work as PDF or turn lecture PDFs into Word documents or PowerPoint decks with total privacy.',
      steps: [
        'Pick your conversion tab (Word/Excel → PDF, PDF → Word, or PDF → PowerPoint).',
        'Upload your document and select the mode (e.g., Exact Layout Mode to preserve Arabic text and tables).',
        'Click Convert to download your ready file immediately — processed 100% locally in your browser.',
      ],
    },
  },
  {
    id: 'merge-organize',
    title: 'دمج وتنظيم الصفحات',
    titleEn: 'Merge & Organize Pages',
    shortTitle: 'دمج وتنظيم',
    shortTitleEn: 'Merge & Organize',
    shortDesc: 'دمج وترتيب وترقيم',
    shortDescEn: 'Merge, sort & stamp',
    description: 'دمج ملفات PDF بمعاينة وترتيب السحب (≡)، تنظيم وتدوير، وترقيم الصفحات والعلامة المائية',
    descriptionEn: 'Merge PDFs with thumbnails & drag handles, rotate/delete/reorder pages, plus Page Numbers & Watermarks',
    icon: Files,
    acceptsPdfQuickOpen: true,
    guide: {
      whatItDoes:
        'تجمع بين «تنظيم الصفحات» (معاينة مصغّرة، سحب وإفلات لإعادة الترتيب، تدوير، حذف، استخراج، وإضافة أرقام الصفحات والعلامة المائية النصية) و«دمج عدة ملفات PDF» مع معاينة الصفحة الأولى لكل ملف ومقبض سحب ثلاثي الخطوط (≡) وعداد فوري لإجمالي الصفحات.',
      whenNeeded:
        'مثالية لتجميع محاضرات الفصل الدراسي في ملف واحد مرتّب، إضافة ترقيم أو علامة مائية لمذكراتك، أو حذف الصفحات غير المطلوبة وتعديل اتجاهها.',
      steps: [
        'اختر «تنظيم الصفحات» لملف واحد أو «دمج عدة ملفات» لعدة ملفات PDF.',
        'رتّب الملفات أو الصفحات بالسحب (≡)، وفعّل ترقيم الصفحات أو العلامة المائية إن رغبت.',
        'اضغط حفظ أو دمج لتحميل الملف الناتج فوراً أو متابعته في أداة أخرى.',
      ],
    },
    guideEn: {
      whatItDoes:
        'Combines Visual Page Organizer (thumbnails, drag-to-reorder, rotate, delete, extract, optional Page Numbers and Custom Text Watermarks) with an upgraded PDF Merger featuring first-page thumbnails, smooth ≡ drag handles, and live total page count.',
      whenNeeded:
        'Perfect for combining semester lectures into one file, stamping page numbers or custom watermarks, removing unwanted pages, or fixing upside-down scans.',
      steps: [
        'Choose Page Organizer for a single PDF or Merge PDFs for combining multiple documents.',
        'Reorder items smoothly with the ≡ handle, rotate/remove pages, or enable Page Numbers & Watermarks.',
        'Click Save or Merge to download immediately or pass straight into another studio tool.',
      ],
    },
  },
  {
    id: 'crop-slicer',
    title: 'القص وتقطيع الشيتات',
    titleEn: 'Crop & 1:1 Sheet Slicer',
    shortTitle: 'القص والشيتات',
    shortTitleEn: 'Crop & Slicer',
    shortDesc: 'تقطيع 1:1 وقص هوامش',
    shortDescEn: '1:1 sheets & margins',
    description: 'تقطيع الشيتات الهندسية A0–B5 بمقياس 1:1، قص المزدوج، وقص الهوامش بجودة فيكتور',
    descriptionEn: 'Lossless vector ISO A0–B5 1:1 architectural sheet slicer, double-spread cutter & margin trimmer',
    icon: Grid3x3,
    acceptsPdfQuickOpen: true,
    guide: {
      whatItDoes:
        'توفر 3 أدوات قص بجودة فيكتور أصلية 100%: «تقطيع الشيتات» للوحات الهندسية (A0–A5 وB0–B5) بمقياس 1:1 بدون هوامش أو بالاقتصاص العائم، و«قص الصفحات المزدوجة» للكتب المصوّرة، و«قص الهوامش البيضاء».',
      whenNeeded:
        'عند طباعة مخطط معماري A0/A1 على طابعة A4/A3 بمقياس 1:1 مع الحفاظ على حدة خطوط CAD/Revit، أو فصل صفحات كتاب مصوّر مزدوجة.',
      steps: [
        'اختر بين تقطيع الشيتات أو قص المزدوج أو قص الهوامش ثم ارفع ملف PDF.',
        'عاين خطوط القص الحمراء المتقطعة واضبط المقاس أو الهوامش بدقة.',
        'اضغط التنفيذ لتحميل ملف فيكتور أصلي 100% دون أي فقدان للدقة.',
      ],
    },
    guideEn: {
      whatItDoes:
        'Three 100% lossless vector cropping tools: Architectural 1:1 Sheet Slicer (ISO A0–A5 & B0–B5 grid tiling + floating crop with 0mm margins), Double-Page Spread Cutter for scanned books, and Margin Trimmer.',
      whenNeeded:
        'When printing large A0/A1 CAD/Revit sheets at exact 1:1 scale on A4/A3 printers, splitting double-page book scans, or trimming excess whitespace.',
      steps: [
        'Choose Sheet Slicer, Spread Cutter, or Margin Trimmer and load your PDF.',
        'Inspect the live dashed red cut preview and adjust dimensions or margins.',
        'Click Execute to export a lossless vector PDF locally on your device.',
      ],
    },
  },
  {
    id: 'pdf-images',
    title: 'محوّل الـ PDF والصور والنصوص',
    titleEn: 'PDF, Images & Text Converter',
    shortTitle: 'صور ونصوص',
    shortTitleEn: 'Images & Text',
    shortDesc: 'تحويل صور واستخراج نص',
    shortDescEn: 'PNG/JPG & extract text',
    description: 'صور إلى PDF، تحويل صفحات PDF إلى صور PNG/JPG، واستخراج النص',
    descriptionEn: 'Convert images to PDF, export PDF pages to PNG/JPG, and extract readable text',
    icon: ImagePlus,
    acceptsPdfQuickOpen: true,
    guide: {
      whatItDoes:
        'مساحة تحويل ثلاثية: «صور إلى PDF» لتحويل الصور إلى مستند مرتّب، «PDF إلى صور» لتصدير الصفحات إلى PNG/JPG منفصلة أو مضغوطة ZIP، و«استخراج النص» لقراءة ونسخ نصوص الصفحات أو حفظها كـ TXT.',
      whenNeeded:
        'عند تجميع صور المحاضرات في PDF، تحويل صفحات معينة إلى صور للمشاركة، أو نسخ نصوص رقمية لتلخيصها.',
      steps: [
        'اختر التبويب المطلوب (صور إلى PDF، PDF إلى صور، أو استخراج النص) ثم ارفع ملفك.',
        'حدّد المقاس أو الصيغة (PNG/JPG) والجودة أو نطاق الصفحات.',
        'حمّل النتيجة فوراً أو انسخ النص بنقرة واحدة — محلياً 100%.',
      ],
    },
    guideEn: {
      whatItDoes:
        'A 3-in-1 converter: Images to PDF for notes and photos, PDF to high-res PNG/JPG images (individual or ZIP), and PDF Text Extractor for instant copy or TXT download.',
      whenNeeded:
        'When bundling photo notes into a PDF, turning PDF pages into shareable images, or copying text from digital study sheets.',
      steps: [
        'Select Images to PDF, PDF to Images, or Extract Text and upload your files.',
        'Pick page size, PNG/JPG format, quality, or page range.',
        'Download or copy immediately — everything runs privately in your browser.',
      ],
    },
  },
  {
    id: 'blank-pdf',
    title: 'إنشاء PDF فارغ ومخطّط',
    titleEn: 'Blank & Ruled PDF Creator',
    shortTitle: 'PDF مخطّط',
    shortTitleEn: 'Ruled PDF',
    shortDesc: 'مسطّر، هندسي، منقّط',
    shortDescEn: 'Ruled, Grid & Dotted',
    description: 'دفاتر فيكتور (خطوط كتابة، مربعات هندسية، ورق منقّط، وتخطيط كورنيل) مع تخصيص لون الخطوط والهوامش',
    descriptionEn: 'Vector notebooks (Ruled, Engineering Grid, Dotted Paper, Cornell) with custom Line Colors & Margins',
    icon: FilePlus2,
    acceptsPdfQuickOpen: false,
    guide: {
      whatItDoes:
        'تُنشئ دفاتر PDF فيكتور 100% تشمل خطوط الكتابة، المربعات الهندسية، الورق المنقّط، تخطيط كورنيل، آيزومترك، وموسيقى بجميع مقاسات ISO A0–B5 مع تخصيص لون الخطوط والهوامش.',
      whenNeeded:
        'عندما تحتاج إلى دفتر رقمي لتطبيقات الكتابة بالقلم على الآيباد والتابلت، أو أوراق مسطّرة وهندسية ومنقّطة للطباعة الفورية.',
      steps: [
        'اختر التخطيط ومقاس الورقة ولون الورق ولون الخطوط وحجم الهوامش.',
        'عاين شكل الصفحة الحية فوراً وقرّر تفعيل ترويسة Ahmed\'s Paper ©.',
        'اضغط «إنشاء وتحميل ملف PDF الآن» ليُحفظ تلقائياً في التحميلات بحدة فيكتور فائقة.',
      ],
    },
    guideEn: {
      whatItDoes:
        'Generates crisp 100% vector PDF notebooks including Ruled Lines, Engineering Grid, Dotted Paper, Cornell Notes, Isometric Grid, and Music Staff in ISO A0–B5 or custom sizes.',
      whenNeeded:
        'Ideal for digital note-taking apps on iPad/tablets or printing crisp custom ruled, engineering grid, and dotted stationery.',
      steps: [
        'Choose your template, paper size, theme, line color, and margin size.',
        'Inspect the live vector preview and toggle the top Ahmed\'s Paper © header.',
        'Click Create PDF to save directly to Downloads with razor-sharp vector lines.',
      ],
    },
  },
  {
    id: 'protect-pdf',
    title: 'حماية وفك قفل PDF',
    titleEn: 'Protect & Unlock PDF',
    shortTitle: 'قفل وفك قفل',
    shortTitleEn: 'Protect / Unlock',
    shortDesc: 'تشفير بكلمة مرور',
    shortDescEn: 'Encrypt & decrypt PDF',
    description: 'تشفير حقيقي لملفات PDF بكلمة مرور وصلاحيات أو فك قفل الملفات المحمية محلياً 100%',
    descriptionEn: 'Real local PDF password encryption with permissions or clean password unlock',
    icon: ShieldCheck,
    acceptsPdfQuickOpen: true,
    isNew: true,
    guide: {
      whatItDoes:
        'تُشفّر ملفات PDF بتشفير قياسي حقيقي يتطلب كلمة المرور في جميع قارئات PDF (Adobe وChrome وXodo وورقة أحمد)، كما تتيح فك قفل أي ملف محمي تملك كلمة مروره وحفظ نسخة نظيفة في الخزنة.',
      whenNeeded:
        'عند مشاركة العقود، الفواتير، الدرجات الجامعية، أو الملفات الشخصية الحساسة وتحتاج لحمايتها بكلمة مرور حقيقية محلياً.',
      steps: [
        'اختر «قفل بكلمة مرور» أو «فك قفل PDF» ثم ارفع ملفك.',
        'أدخل كلمة المرور المطلوبة واضبط الصلاحيات (مثل الطباعة أو النسخ).',
        'احفظ النسخة المحمية في الخزنة أو نزّلها فوراً دون رفعها لأي خادم.',
      ],
    },
    guideEn: {
      whatItDoes:
        'Applies real standard PDF password encryption enforced by Adobe Acrobat, Chrome, Xodo, and Ahmed\'s Paper, or cleanly unlocks password-protected PDFs locally.',
      whenNeeded:
        'Whenever you share contracts, transcripts, or sensitive personal PDFs and want genuine offline password protection.',
      steps: [
        'Pick Protect PDF or Unlock PDF and load your file.',
        'Enter the password and optional owner permissions.',
        'Save a copy directly to your Vault or download immediately — 100% local.',
      ],
    },
  },
  {
    id: 'compare-pdf',
    title: 'وضع المقارنة المزدوج',
    titleEn: 'Dual-Pane Compare Mode',
    shortTitle: 'مقارنة ملفين',
    shortTitleEn: 'Compare PDFs',
    shortDesc: 'عرض مزدوج متزامن',
    shortDescEn: 'Side-by-side sync view',
    description: 'مقارنة ملفين PDF أو صفحتين مختلفتين جنباً إلى جنب مع التمرير المتزامن وزر التبديل السريع A ⇄ B',
    descriptionEn: 'Compare two PDFs or two pages side-by-side with synchronized scrolling and mobile A ⇄ B flip',
    icon: Columns2,
    acceptsPdfQuickOpen: true,
    isNew: true,
    guide: {
      whatItDoes:
        'يعرض مستندين PDF (أو صفحتين من نفس المستند) جنباً إلى جنب على الشاشات العريضة أو أعلى/أسفل على الهاتف مع خيار التمرير المتزامن وتبديل الشاشة الكاملة السريع A ⇄ B.',
      whenNeeded:
        'لمراجعة مسودّتين من بحث أو عقد، مقارنة مخططين هندسيين، أو مطابقة الأسئلة مع نموذج الإجابات.',
      steps: [
        'اختر الملف الأول ثم اختر الملف الثاني من الخزنة أو التبويبات أو جهازك (أو نفس الملف).',
        'فعّل «تمرير متزامن» للتنقل بين الصفحات في اللوحتين معاً.',
        'على الهاتف استخدم زر A ⇄ B للتبديل الفوري بشاشة كاملة بين المستندين.',
      ],
    },
    guideEn: {
      whatItDoes:
        'Displays two PDFs (or two pages of the same document) side-by-side on desktop/tablet or stacked on mobile with Sync Scroll and a 1-tap A ⇄ B full-screen flip toggle.',
      whenNeeded:
        'Ideal for reviewing two drafts of a contract, comparing architectural revisions, or studying questions next to answer keys.',
      steps: [
        'Pick Document A and choose Document B from your Vault, open tabs, device, or Same Document.',
        'Toggle Sync Scroll to lock vertical scrolling and page stepping across both panes.',
        'On mobile portrait, tap A ⇄ B to quickly flip full-screen between Document A and B.',
      ],
    },
  },
  {
    id: 'print-booklet',
    title: 'تجهيز الطباعة والكتيب',
    titleEn: 'Print Prep & Booklet Studio',
    shortTitle: 'تجهيز الطباعة والكتيب',
    shortTitleEn: 'Print & Booklet',
    shortDesc: 'تقسيم وجهين، زوجي/فردي، كتيّب',
    shortDescEn: 'Spread split, odd/even, booklet',
    description: 'تقسيم الصفحات المزدوجة، فصل الفردي والزوجي للطباعة، وتجميع الكتيّبات A4 محلياً',
    descriptionEn: 'Split double spreads, extract odd/even duplex pages, and impose A4 saddle-stitch booklets locally',
    icon: Printer,
    acceptsPdfQuickOpen: true,
    guide: {
      whatItDoes:
        'استوديو متكامل لتجهيز ملفات PDF للطباعة محلياً: تقسيم الصفحات المزدوجة (وجهين في صفحة واحدة) مع حماية الغلاف، فصل الصفحات الفردية والزوجية للطباعة اليدوية على الوجهين، وترتيب الصفحات ككتيّب مطبوع على ورق A4 أفقي.',
      whenNeeded:
        'عند طباعة مذكرة أو كتاب مصور على الوجهين، تحويل ملازم من وجهين إلى صفحات منفردة للقراءة، أو تجهيز كتيّب جاهز للتدبيس من المنتصف.',
      steps: [
        'اختر ملف PDF من مكتبة التطبيق أو من جهازك.',
        'انتقل بين التبويبات الثلاثة (تقسيم وجهين، زوجي وفردي، دمج ككتيّب) واضبط اتجاه القراءة أو التجليد.',
        'اضغط زر التنفيذ ثم احفظ الملف في المكتبة أو حمّله أو افتحه مباشرة في القارئ.',
      ],
    },
    guideEn: {
      whatItDoes:
        'Complete local PDF print-prep studio: split 2-up spread pages cleanly while keeping single covers intact, extract odd/even files for manual duplex printing, and impose saddle-stitch booklets onto A4 landscape sheets.',
      whenNeeded:
        'Ideal for double-sided printing on standard printers, splitting 2-up textbook scans into single pages, or making folded saddle-stitch booklets.',
      steps: [
        'Choose a PDF from your local Library or upload from your device.',
        'Switch between Spread Splitter, Odd & Even, and Booklet Imposition tabs and pick RTL/LTR order.',
        'Generate the PDF, save it directly to your Library, download it, or open it in the Reader.',
      ],
    },
  },
];

export function getToolById(toolId) {
  if (toolId === 'smart-scanner') return SCANNER_TOOL_DEF;
  return V2_TOOLS.find((t) => t.id === toolId) || null;
}

export function getLocalizedTool(tool, lang = 'ar') {
  if (!tool) return null;
  const isEn = lang === 'en';
  return {
    ...tool,
    title: isEn ? tool.titleEn || tool.title : tool.title,
    shortTitle: isEn ? tool.shortTitleEn || tool.shortTitle : tool.shortTitle,
    shortDesc: isEn ? tool.shortDescEn || tool.shortDesc : tool.shortDesc,
    description: isEn ? tool.descriptionEn || tool.description : tool.description,
    guide: isEn ? tool.guideEn || tool.guide : tool.guide,
  };
}
