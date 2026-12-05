import React from 'react'

export type MiningIconCategory =
  | 'feeding'
  | 'crushing'
  | 'screening'
  | 'grinding'
  | 'separation'
  | 'conveying'

export interface MiningIconDef {
  id: string
  label: string
  category: MiningIconCategory
  keywords: string
  defaultColor: string
  /** SVG inner markup on a 48x48 viewBox using stroke="currentColor" */
  svgBody: string
}

export const MINING_ICON_CATEGORIES: { key: MiningIconCategory; label: string; color: string }[] = [
  { key: 'feeding', label: 'تغذیه و ذخیره', color: '#0284c7' },
  { key: 'crushing', label: 'خردایش', color: '#ea580c' },
  { key: 'screening', label: 'سرند و طبقه‌بندی', color: '#7c3aed' },
  { key: 'grinding', label: 'آسیاکنی', color: '#b45309' },
  { key: 'separation', label: 'پرعیارسازی و آبگیری', color: '#059669' },
  { key: 'conveying', label: 'انتقال و تجهیزات جانبی', color: '#334155' },
]

export const MINING_ICONS: MiningIconDef[] = [
  // ── تغذیه و ذخیره ──
  {
    id: 'hopper',
    label: 'قیف تغذیه (هاپر)',
    category: 'feeding',
    keywords: 'hopper bin feed قیف هاپر تغذیه خوراک',
    defaultColor: '#0284c7',
    svgBody: `
      <polygon points="8,10 40,10 30,28 30,38 18,38 18,28" fill="currentColor" fill-opacity="0.08" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/>
      <line x1="12" y1="16" x2="36" y2="16" stroke="currentColor" stroke-width="1.4" stroke-dasharray="3 2"/>
      <line x1="24" y1="38" x2="24" y2="43" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
      <path d="M20 40l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
    `,
  },
  {
    id: 'apron_feeder',
    label: 'اپرون فیدر (تغذیه‌کننده صفحه‌ای)',
    category: 'feeding',
    keywords: 'apron feeder فیدر اپرون صفحه‌ای تغذیه',
    defaultColor: '#0284c7',
    svgBody: `
      <rect x="7" y="20" width="34" height="10" rx="5" fill="currentColor" fill-opacity="0.08" stroke="currentColor" stroke-width="1.9"/>
      <circle cx="12" cy="25" r="2.5" fill="none" stroke="currentColor" stroke-width="1.7"/>
      <circle cx="36" cy="25" r="2.5" fill="none" stroke="currentColor" stroke-width="1.7"/>
      <path d="M16 17v3M21 17v3M27 17v3M32 17v3" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
      <path d="M12 34h24M32 31l4 3-4 3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
    `,
  },
  {
    id: 'vibrating_feeder',
    label: 'ویبره فیدر / گریزلی فیدر',
    category: 'feeding',
    keywords: 'vibrating grizzly feeder ویبره فیدر گریزلی',
    defaultColor: '#0284c7',
    svgBody: `
      <path d="M8 15l32 6v7L8 22z" fill="currentColor" fill-opacity="0.09" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/>
      <path d="M13 28v7M35 31v6M10 35h6M32 37h6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
      <path d="M20 11l3 2-3 2M28 13l3 2-3 2" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
    `,
  },
  {
    id: 'silo',
    label: 'سیلو / مخزن ذخیره',
    category: 'feeding',
    keywords: 'silo tank storage سیلو مخزن باین',
    defaultColor: '#0284c7',
    svgBody: `
      <path d="M13 13a11 4 0 0 1 22 0v18l-11 9-11-9z" fill="currentColor" fill-opacity="0.08" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/>
      <ellipse cx="24" cy="13" rx="11" ry="3.5" fill="none" stroke="currentColor" stroke-width="1.6"/>
      <line x1="13" y1="22" x2="35" y2="22" stroke="currentColor" stroke-width="1.3" stroke-dasharray="3 2"/>
      <line x1="13" y1="31" x2="13" y2="41" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
      <line x1="35" y1="31" x2="35" y2="41" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
    `,
  },
  {
    id: 'stockpile',
    label: 'دپو / استاک‌پایل',
    category: 'feeding',
    keywords: 'stockpile pile دپو انباشت استاک پایل',
    defaultColor: '#0284c7',
    svgBody: `
      <path d="M6 36L20 16l4 4 4-4 14 20z" fill="currentColor" fill-opacity="0.1" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/>
      <line x1="4" y1="36" x2="44" y2="36" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
      <path d="M24 8v6M21 11l3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
    `,
  },

  // ── خردایش ──
  {
    id: 'jaw_crusher',
    label: 'سنگ‌شکن فکی',
    category: 'crushing',
    keywords: 'jaw crusher سنگ شکن فکی اولیه',
    defaultColor: '#ea580c',
    svgBody: `
      <path d="M10 10h28v26H10z" fill="currentColor" fill-opacity="0.05" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
      <path d="M15 12l5 22M33 12l-6 22" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
      <path d="M16 18l3 2-3 2M32 18l-3 2 3 2" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="33" cy="14" r="2.2" fill="currentColor"/>
      <path d="M21 39l3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
    `,
  },
  {
    id: 'gyratory_crusher',
    label: 'سنگ‌شکن ژیراتوری',
    category: 'crushing',
    keywords: 'gyratory crusher ژیراتوری اولیه سنگ شکن',
    defaultColor: '#ea580c',
    svgBody: `
      <polygon points="9,10 39,10 33,34 15,34" fill="currentColor" fill-opacity="0.07" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/>
      <polygon points="24,13 30,33 18,33" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
      <line x1="24" y1="7" x2="24" y2="39" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
      <line x1="17" y1="39" x2="31" y2="39" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
    `,
  },
  {
    id: 'cone_crusher',
    label: 'سنگ‌شکن مخروطی / هیدروکن',
    category: 'crushing',
    keywords: 'cone hydrocone crusher هیدروکن مخروطی ثانویه ثالثیه',
    defaultColor: '#ea580c',
    svgBody: `
      <path d="M12 12h24l-5 10 7 12H10l7-12z" fill="currentColor" fill-opacity="0.07" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/>
      <polygon points="24,18 33,34 15,34" fill="currentColor" fill-opacity="0.2" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
      <line x1="24" y1="8" x2="24" y2="18" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
      <rect x="20" y="34" width="8" height="6" rx="1" fill="none" stroke="currentColor" stroke-width="1.7"/>
    `,
  },
  {
    id: 'impact_crusher',
    label: 'سنگ‌شکن چکشی / کوبیت',
    category: 'crushing',
    keywords: 'impact hammer kubit کوبیت چکشی ایمپکت سنگ شکن',
    defaultColor: '#ea580c',
    svgBody: `
      <path d="M10 14h24l6 10v14H10z" fill="currentColor" fill-opacity="0.07" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/>
      <circle cx="24" cy="26" r="7" fill="currentColor" fill-opacity="0.12" stroke="currentColor" stroke-width="1.8"/>
      <path d="M24 17v4M24 31v4M15 26h4M29 26h4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
      <circle cx="24" cy="26" r="2" fill="currentColor"/>
    `,
  },
  {
    id: 'roll_crusher',
    label: 'سنگ‌شکن غلتکی',
    category: 'crushing',
    keywords: 'roll crusher غلتکی والسی خردایش',
    defaultColor: '#ea580c',
    svgBody: `
      <rect x="7" y="13" width="34" height="22" rx="3" fill="currentColor" fill-opacity="0.05" stroke="currentColor" stroke-width="1.8"/>
      <circle cx="18" cy="24" r="6.5" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="1.9"/>
      <circle cx="30" cy="24" r="6.5" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="1.9"/>
      <circle cx="18" cy="24" r="1.8" fill="currentColor"/>
      <circle cx="30" cy="24" r="1.8" fill="currentColor"/>
      <path d="M24 7v5M24 36v5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
    `,
  },
  {
    id: 'hpgr',
    label: 'غلتک پرفشار (HPGR)',
    category: 'crushing',
    keywords: 'hpgr high pressure grinding rolls غلتک پرفشار',
    defaultColor: '#ea580c',
    svgBody: `
      <rect x="8" y="12" width="32" height="24" rx="2" fill="currentColor" fill-opacity="0.05" stroke="currentColor" stroke-width="1.8"/>
      <circle cx="18.5" cy="24" r="6" fill="currentColor" fill-opacity="0.15" stroke="currentColor" stroke-width="1.9"/>
      <circle cx="29.5" cy="24" r="6" fill="currentColor" fill-opacity="0.15" stroke="currentColor" stroke-width="1.9"/>
      <path d="M4 24h5M44 24h-5M7 21l3 3-3 3M41 21l-3 3 3 3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
    `,
  },

  // ── سرند و طبقه‌بندی ──
  {
    id: 'vibrating_screen',
    label: 'سرند ارتعاشی',
    category: 'screening',
    keywords: 'vibrating screen سرند الک دانه بندی',
    defaultColor: '#7c3aed',
    svgBody: `
      <path d="M8 14l32 8v10L8 24z" fill="currentColor" fill-opacity="0.08" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/>
      <line x1="10" y1="19" x2="38" y2="26" stroke="currentColor" stroke-width="1.7" stroke-dasharray="3 2.5"/>
      <circle cx="24" cy="14" r="2.5" fill="none" stroke="currentColor" stroke-width="1.6"/>
      <path d="M12 27v8M36 33v6M24 30v9M21 37l3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
    `,
  },
  {
    id: 'multi_deck_screen',
    label: 'سرند چندطبقه',
    category: 'screening',
    keywords: 'multi deck screen سرند دوطبقه سه طبقه',
    defaultColor: '#7c3aed',
    svgBody: `
      <path d="M7 10l34 7v17L7 27z" fill="currentColor" fill-opacity="0.07" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/>
      <line x1="9" y1="15.5" x2="39" y2="21.5" stroke="currentColor" stroke-width="1.5" stroke-dasharray="3 2"/>
      <line x1="9" y1="21.5" x2="39" y2="27.5" stroke="currentColor" stroke-width="1.5" stroke-dasharray="3 2"/>
      <path d="M12 31v7M36 35v5M24 34v6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
    `,
  },
  {
    id: 'trommel_screen',
    label: 'سرند دوار / ترومل',
    category: 'screening',
    keywords: 'trommel drum screen ترومل سرند دوار استوانه',
    defaultColor: '#7c3aed',
    svgBody: `
      <ellipse cx="12" cy="22" rx="4" ry="9" fill="currentColor" fill-opacity="0.1" stroke="currentColor" stroke-width="1.8"/>
      <ellipse cx="36" cy="26" rx="4" ry="9" fill="none" stroke="currentColor" stroke-width="1.8"/>
      <line x1="12" y1="13" x2="36" y2="17" stroke="currentColor" stroke-width="1.9"/>
      <line x1="12" y1="31" x2="36" y2="35" stroke="currentColor" stroke-width="1.9"/>
      <line x1="19" y1="15" x2="19" y2="31" stroke="currentColor" stroke-width="1.3" stroke-dasharray="2.5 2"/>
      <line x1="28" y1="16" x2="28" y2="33" stroke="currentColor" stroke-width="1.3" stroke-dasharray="2.5 2"/>
    `,
  },
  {
    id: 'hydrocyclone',
    label: 'هیدروسیکلون',
    category: 'screening',
    keywords: 'hydrocyclone cyclone هیدروسیکلون سیکلون طبقه بندی',
    defaultColor: '#7c3aed',
    svgBody: `
      <rect x="14" y="10" width="20" height="9" rx="1" fill="currentColor" fill-opacity="0.1" stroke="currentColor" stroke-width="1.9"/>
      <polygon points="14,19 34,19 26,38 22,38" fill="currentColor" fill-opacity="0.08" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/>
      <path d="M8 14h6M24 6v4M24 38v5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
      <path d="M21 7l3-3 3 3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
    `,
  },
  {
    id: 'spiral_classifier',
    label: 'کلاسیفایر مارپیچی',
    category: 'screening',
    keywords: 'spiral classifier کلاسیفایر مارپیچ طبقه بند',
    defaultColor: '#7c3aed',
    svgBody: `
      <path d="M8 30l30-16v12L14 38z" fill="currentColor" fill-opacity="0.08" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/>
      <path d="M12 31l24-12" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
      <path d="M17 26l2 5M23 23l2 5M29 20l2 5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
    `,
  },

  // ── آسیاکنی ──
  {
    id: 'ball_mill',
    label: 'آسیاب گلوله‌ای (Ball Mill)',
    category: 'grinding',
    keywords: 'ball mill آسیاب گلوله ای آسیا بال میل',
    defaultColor: '#b45309',
    svgBody: `
      <rect x="10" y="13" width="28" height="22" rx="3" fill="currentColor" fill-opacity="0.1" stroke="currentColor" stroke-width="1.9"/>
      <path d="M6 21h4v6H6zM38 21h4v6h-4z" fill="none" stroke="currentColor" stroke-width="1.8"/>
      <circle cx="19" cy="24" r="2.2" fill="currentColor"/>
      <circle cx="25" cy="28" r="2.2" fill="currentColor"/>
      <circle cx="29" cy="21" r="2.2" fill="currentColor"/>
      <line x1="15" y1="35" x2="15" y2="40" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
      <line x1="33" y1="35" x2="33" y2="40" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
    `,
  },
  {
    id: 'sag_mill',
    label: 'آسیاب سگ‌میل (SAG Mill)',
    category: 'grinding',
    keywords: 'sag mill ag سگ میل آسیاب خود شکن',
    defaultColor: '#b45309',
    svgBody: `
      <rect x="14" y="10" width="20" height="28" rx="3" fill="currentColor" fill-opacity="0.1" stroke="currentColor" stroke-width="1.9"/>
      <path d="M8 21h6v6H8zM34 21h6v6h-6z" fill="none" stroke="currentColor" stroke-width="1.8"/>
      <path d="M24 14v20M18 18v12M30 18v12" stroke="currentColor" stroke-width="1.6" stroke-dasharray="2.5 2"/>
      <line x1="14" y1="38" x2="34" y2="38" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
    `,
  },
  {
    id: 'rod_mill',
    label: 'آسیاب میله‌ای (Rod Mill)',
    category: 'grinding',
    keywords: 'rod mill آسیاب میله ای راد میل',
    defaultColor: '#b45309',
    svgBody: `
      <rect x="9" y="15" width="30" height="18" rx="2.5" fill="currentColor" fill-opacity="0.1" stroke="currentColor" stroke-width="1.9"/>
      <path d="M5 21h4v6H5zM39 21h4v6h-4z" fill="none" stroke="currentColor" stroke-width="1.8"/>
      <line x1="14" y1="20" x2="34" y2="20" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
      <line x1="14" y1="24" x2="34" y2="24" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
      <line x1="14" y1="28" x2="34" y2="28" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
    `,
  },

  // ── پرعیارسازی و آبگیری ──
  {
    id: 'magnetic_separator',
    label: 'جداکننده مغناطیسی (درام مگنت)',
    category: 'separation',
    keywords: 'magnetic separator drum درام مگنت سپراتور مغناطیسی',
    defaultColor: '#059669',
    svgBody: `
      <circle cx="24" cy="22" r="10" fill="currentColor" fill-opacity="0.1" stroke="currentColor" stroke-width="1.9"/>
      <path d="M20 17v6a4 4 0 0 0 8 0v-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
      <path d="M12 31c4 5 20 5 24 0" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
      <path d="M16 37l-2 4M32 37l2 4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
    `,
  },
  {
    id: 'flotation_cell',
    label: 'سلول فلوتاسیون',
    category: 'separation',
    keywords: 'flotation cell فلوتاسیون سلول کف شناورسازی',
    defaultColor: '#059669',
    svgBody: `
      <path d="M10 16h28v18l-4 5H14l-4-5z" fill="currentColor" fill-opacity="0.08" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/>
      <line x1="24" y1="8" x2="24" y2="31" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>
      <path d="M18 31h12" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
      <circle cx="17" cy="21" r="1.5" fill="currentColor"/>
      <circle cx="31" cy="22" r="1.5" fill="currentColor"/>
      <circle cx="20" cy="25" r="1.2" fill="currentColor"/>
    `,
  },
  {
    id: 'jig_concentrator',
    label: 'دستگاه جیگ (Jig)',
    category: 'separation',
    keywords: 'jig concentrator جیگ ثقلی پرعیار',
    defaultColor: '#059669',
    svgBody: `
      <path d="M10 14h28v12L24 38 10 26z" fill="currentColor" fill-opacity="0.08" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/>
      <line x1="10" y1="21" x2="38" y2="21" stroke="currentColor" stroke-width="1.6" stroke-dasharray="3 2"/>
      <path d="M24 38v5M19 10l5 3 5-3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
    `,
  },
  {
    id: 'shaking_table',
    label: 'میز لرزان (Shaking Table)',
    category: 'separation',
    keywords: 'shaking table میز لرزان ثقلی',
    defaultColor: '#059669',
    svgBody: `
      <polygon points="8,18 38,14 40,28 10,32" fill="currentColor" fill-opacity="0.1" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/>
      <line x1="13" y1="22" x2="35" y2="19" stroke="currentColor" stroke-width="1.4"/>
      <line x1="14" y1="26" x2="36" y2="23" stroke="currentColor" stroke-width="1.4"/>
      <path d="M14 34v5M34 31v8M6 25h3M4 23l2 2-2 2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
    `,
  },
  {
    id: 'spiral_concentrator',
    label: 'اسپیرال ثقلی',
    category: 'separation',
    keywords: 'spiral concentrator اسپیرال ثقلی مارپیچ',
    defaultColor: '#059669',
    svgBody: `
      <line x1="24" y1="7" x2="24" y2="41" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
      <path d="M16 12c0 4 16 4 16 8s-16 4-16 8 16 4 16 8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
      <circle cx="24" cy="41" r="2" fill="currentColor"/>
    `,
  },
  {
    id: 'thickener',
    label: 'تیکنر / غلیظ‌کننده',
    category: 'separation',
    keywords: 'thickener clarifier تیکنر غلیظ کننده آبگیری',
    defaultColor: '#059669',
    svgBody: `
      <path d="M7 18h34v8l-17 9-17-9z" fill="currentColor" fill-opacity="0.09" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/>
      <line x1="24" y1="9" x2="24" y2="33" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
      <line x1="12" y1="13" x2="36" y2="13" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>
      <path d="M14 26l10 4 10-4" fill="none" stroke="currentColor" stroke-width="1.5"/>
      <line x1="24" y1="35" x2="24" y2="42" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
    `,
  },
  {
    id: 'filter_press',
    label: 'فیلترپرس',
    category: 'separation',
    keywords: 'filter press dewatering فیلترپرس آبگیری کیک',
    defaultColor: '#059669',
    svgBody: `
      <rect x="7" y="13" width="34" height="20" rx="2" fill="currentColor" fill-opacity="0.06" stroke="currentColor" stroke-width="1.8"/>
      <path d="M14 15v16M19 15v16M24 15v16M29 15v16M34 15v16" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"/>
      <line x1="10" y1="33" x2="10" y2="40" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
      <line x1="38" y1="33" x2="38" y2="40" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
    `,
  },
  {
    id: 'vacuum_filter',
    label: 'فیلتر وکیوم دیسکی / درامی',
    category: 'separation',
    keywords: 'vacuum disc drum filter فیلتر وکیوم دیسکی درامی',
    defaultColor: '#059669',
    svgBody: `
      <path d="M9 25h30v10a4 4 0 0 1-4 4H13a4 4 0 0 1-4-4z" fill="currentColor" fill-opacity="0.07" stroke="currentColor" stroke-width="1.8"/>
      <circle cx="24" cy="22" r="10" fill="currentColor" fill-opacity="0.1" stroke="currentColor" stroke-width="1.9"/>
      <line x1="14" y1="22" x2="34" y2="22" stroke="currentColor" stroke-width="1.5"/>
      <circle cx="24" cy="22" r="2.3" fill="currentColor"/>
    `,
  },

  // ── انتقال، پمپاژ و تجهیزات جانبی ──
  {
    id: 'conveyor_belt',
    label: 'نوار نقاله',
    category: 'conveying',
    keywords: 'conveyor belt نوار نقاله انتقال کانوایر',
    defaultColor: '#334155',
    svgBody: `
      <rect x="6" y="19" width="36" height="10" rx="5" fill="currentColor" fill-opacity="0.09" stroke="currentColor" stroke-width="1.9"/>
      <circle cx="11" cy="24" r="2.5" fill="currentColor"/>
      <circle cx="37" cy="24" r="2.5" fill="currentColor"/>
      <circle cx="24" cy="24" r="1.5" fill="currentColor"/>
      <path d="M16 14h16M29 11l3 3-3 3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
    `,
  },
  {
    id: 'bucket_elevator',
    label: 'الواتور قاشقکی',
    category: 'conveying',
    keywords: 'bucket elevator الواتور قاشقکی بالابر',
    defaultColor: '#334155',
    svgBody: `
      <rect x="16" y="7" width="16" height="34" rx="4" fill="currentColor" fill-opacity="0.07" stroke="currentColor" stroke-width="1.9"/>
      <circle cx="24" cy="13" r="2.5" fill="none" stroke="currentColor" stroke-width="1.7"/>
      <circle cx="24" cy="35" r="2.5" fill="none" stroke="currentColor" stroke-width="1.7"/>
      <path d="M16 20h5M27 25h5M16 30h5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
    `,
  },
  {
    id: 'slurry_pump',
    label: 'پمپ اسلاری / پالپ',
    category: 'conveying',
    keywords: 'slurry pump centrifugal پمپ اسلاری پالپ دوغاب',
    defaultColor: '#0284c7',
    svgBody: `
      <circle cx="23" cy="25" r="10" fill="currentColor" fill-opacity="0.1" stroke="currentColor" stroke-width="1.9"/>
      <path d="M23 15h14v7H32" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/>
      <line x1="7" y1="25" x2="13" y2="25" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
      <circle cx="23" cy="25" r="3" fill="none" stroke="currentColor" stroke-width="1.8"/>
      <path d="M15 39h16" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
    `,
  },
  {
    id: 'water_pump',
    label: 'پمپ آب',
    category: 'conveying',
    keywords: 'water pump پمپ آب آبرسانی',
    defaultColor: '#0284c7',
    svgBody: `
      <circle cx="24" cy="26" r="9" fill="currentColor" fill-opacity="0.09" stroke="currentColor" stroke-width="1.9"/>
      <path d="M24 10c3 4 4 6 4 8a4 4 0 0 1-8 0c0-2 1-4 4-8z" fill="currentColor" fill-opacity="0.2" stroke="currentColor" stroke-width="1.5"/>
      <path d="M9 26h6M33 26h6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
    `,
  },
  {
    id: 'air_compressor',
    label: 'کمپرسور هوا / بلوئر',
    category: 'conveying',
    keywords: 'air compressor blower کمپرسور بلوئر هوا',
    defaultColor: '#334155',
    svgBody: `
      <rect x="9" y="17" width="30" height="16" rx="7" fill="currentColor" fill-opacity="0.09" stroke="currentColor" stroke-width="1.9"/>
      <circle cx="18" cy="25" r="4" fill="none" stroke="currentColor" stroke-width="1.7"/>
      <path d="M26 22h8M26 26h8M14 33v5M34 33v5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
    `,
  },
  {
    id: 'dust_collector',
    label: 'غبارگیر / بگ‌فیلتر',
    category: 'conveying',
    keywords: 'dust collector baghouse غبارگیر بگ فیلتر بگفیلتر',
    defaultColor: '#334155',
    svgBody: `
      <path d="M12 10h24v19l-12 10-12-10z" fill="currentColor" fill-opacity="0.08" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/>
      <line x1="18" y1="14" x2="18" y2="25" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
      <line x1="24" y1="14" x2="24" y2="25" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
      <line x1="30" y1="14" x2="30" y2="25" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
    `,
  },
  {
    id: 'belt_scale',
    label: 'باسکول نواری / توزین',
    category: 'conveying',
    keywords: 'belt scale weighbridge باسکول توزین ترازو',
    defaultColor: '#334155',
    svgBody: `
      <rect x="7" y="25" width="34" height="8" rx="4" fill="currentColor" fill-opacity="0.08" stroke="currentColor" stroke-width="1.9"/>
      <rect x="17" y="10" width="14" height="9" rx="2" fill="currentColor" fill-opacity="0.12" stroke="currentColor" stroke-width="1.7"/>
      <line x1="24" y1="19" x2="24" y2="25" stroke="currentColor" stroke-width="1.8"/>
      <line x1="21" y1="14.5" x2="27" y2="14.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
    `,
  },
  {
    id: 'metal_detector',
    label: 'فلزیاب / مگنت آویز',
    category: 'conveying',
    keywords: 'metal detector overband magnet فلزیاب مگنت آویز',
    defaultColor: '#334155',
    svgBody: `
      <rect x="12" y="10" width="24" height="9" rx="2" fill="currentColor" fill-opacity="0.12" stroke="currentColor" stroke-width="1.9"/>
      <path d="M18 22l-2 4M24 22v5M30 22l2 4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>
      <rect x="8" y="30" width="32" height="7" rx="3.5" fill="none" stroke="currentColor" stroke-width="1.8"/>
    `,
  },
  {
    id: 'sampler',
    label: 'نمونه‌گیر اتوماتیک',
    category: 'conveying',
    keywords: 'sampler sample cutter نمونه گیر نمونه بردار',
    defaultColor: '#334155',
    svgBody: `
      <rect x="11" y="11" width="26" height="14" rx="2" fill="currentColor" fill-opacity="0.08" stroke="currentColor" stroke-width="1.8"/>
      <path d="M24 11v21l-5 6h10l-5-6" fill="currentColor" fill-opacity="0.12" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
      <line x1="16" y1="18" x2="32" y2="18" stroke="currentColor" stroke-width="1.5" stroke-dasharray="3 2"/>
    `,
  },
  {
    id: 'electrical_panel',
    label: 'پست برق / تابلو کنترل',
    category: 'conveying',
    keywords: 'electrical panel substation power برق تابلو پست',
    defaultColor: '#334155',
    svgBody: `
      <rect x="11" y="9" width="26" height="30" rx="3" fill="currentColor" fill-opacity="0.08" stroke="currentColor" stroke-width="1.9"/>
      <path d="M25 15l-6 9h5l-2 9 7-10h-5z" fill="currentColor" fill-opacity="0.25" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>
    `,
  },
  {
    id: 'generic_machine',
    label: 'تجهیز عمومی / دستگاه',
    category: 'conveying',
    keywords: 'machine equipment generic دستگاه تجهیز عمومی',
    defaultColor: '#0f2040',
    svgBody: `
      <rect x="9" y="11" width="30" height="26" rx="4" fill="currentColor" fill-opacity="0.08" stroke="currentColor" stroke-width="1.9"/>
      <circle cx="24" cy="24" r="6" fill="none" stroke="currentColor" stroke-width="1.8"/>
      <path d="M24 15v3M24 30v3M15 24h3M30 24h3" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
      <circle cx="24" cy="24" r="1.8" fill="currentColor"/>
    `,
  },
]

const ICON_MAP = new Map(MINING_ICONS.map((i) => [i.id, i]))

export function getMiningIconDef(id?: string | null): MiningIconDef {
  return (id ? ICON_MAP.get(id) : undefined) ?? ICON_MAP.get('generic_machine')!
}

export function miningIconSvgMarkup(id?: string | null, color = 'currentColor', size = 36): string {
  const def = getMiningIconDef(id)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 48 48" style="color:${color}">${def.svgBody}</svg>`
}

export function MiningEquipmentIcon({
  id,
  className = 'h-9 w-9',
  color,
}: {
  id?: string | null
  className?: string
  color?: string
}) {
  const def = getMiningIconDef(id)
  return (
    <svg
      viewBox="0 0 48 48"
      className={className}
      style={color ? { color } : undefined}
      aria-label={def.label}
      dangerouslySetInnerHTML={{ __html: def.svgBody }}
    />
  )
}

/** حدس هوشمند آیکون معدنی از روی نام دستگاه یا الگوی آن */
export function guessMiningIcon(nameOrTemplate: string): string {
  const s = (nameOrTemplate || '').toLowerCase()
  const rules: [RegExp, string][] = [
    [/فکی|jaw/, 'jaw_crusher'],
    [/ژیراتوری|gyratory/, 'gyratory_crusher'],
    [/هیدروکن|مخروطی|cone|hydro/, 'cone_crusher'],
    [/کوبیت|چکشی|ایمپکت|impact|hammer/, 'impact_crusher'],
    [/hpgr|پرفشار/, 'hpgr'],
    [/غلتکی|والس|roll/, 'roll_crusher'],
    [/دوطبقه|چندطبقه|سه طبقه|multi.?deck/, 'multi_deck_screen'],
    [/ترومل|دوار|trommel/, 'trommel_screen'],
    [/سرند|الک|screen/, 'vibrating_screen'],
    [/هیدروسیکلون|سیکلون|cyclone/, 'hydrocyclone'],
    [/کلاسیفایر|classifier/, 'spiral_classifier'],
    [/سگ.?میل|sag/, 'sag_mill'],
    [/میله|rod/, 'rod_mill'],
    [/آسیاب|بال.?میل|گلوله|ball.?mill|mill/, 'ball_mill'],
    [/اپرون|صفحه|apron/, 'apron_feeder'],
    [/ویبره.?فیدر|گریزلی|فیدر|feeder|grizzly/, 'vibrating_feeder'],
    [/هاپر|قیف|hopper|bin/, 'hopper'],
    [/سیلو|مخزن|silo|tank/, 'silo'],
    [/دپو|استاک|stock/, 'stockpile'],
    [/مغناطیس|درام|سپراتور|magnetic/, 'magnetic_separator'],
    [/فلوتاسیون|flotation/, 'flotation_cell'],
    [/جیگ|jig/, 'jig_concentrator'],
    [/میز|لرزان|shaking/, 'shaking_table'],
    [/اسپیرال|spiral/, 'spiral_concentrator'],
    [/تیکنر|غلیظ|thickener/, 'thickener'],
    [/فیلترپرس|filter.?press/, 'filter_press'],
    [/وکیوم|فیلتر|vacuum|filter/, 'vacuum_filter'],
    [/الواتور|بالابر|elevator/, 'bucket_elevator'],
    [/نوار|نقاله|کانوایر|conveyor|belt/, 'conveyor_belt'],
    [/باسکول|توزین|scale|weigh/, 'belt_scale'],
    [/فلزیاب|مگنت.?آویز|detector/, 'metal_detector'],
    [/نمونه|sampler/, 'sampler'],
    [/غبار|بگ.?فیلتر|dust|baghouse/, 'dust_collector'],
    [/کمپرسور|بلوئر|compressor|blower/, 'air_compressor'],
    [/پمپ.?آب|water.?pump/, 'water_pump'],
    [/پمپ|pump|اسلاری/, 'slurry_pump'],
    [/برق|پست|تابلو|electric|panel/, 'electrical_panel'],
  ]
  for (const [re, iconId] of rules) {
    if (re.test(s)) return iconId
  }
  return 'generic_machine'
}
