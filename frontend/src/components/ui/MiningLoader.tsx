import { useEffect, useId, useState } from 'react'
import { subscribeDbLoading } from '../../api/loadingStore'

export interface MiningLoaderProps {
  label?: string
  sublabel?: string
  variant?: 'card' | 'page' | 'bar' | 'inline'
  className?: string
}

/**
 * صحنه گرافیکی متحرک معدن با SVG:
 * سنگ‌شکن فکی + انتقال سنگ‌دانه روی نوار نقاله گردان + بارگیری در واگن معدنی
 */
export function MiningSceneSvg({ size = 'md' }: { size?: 'sm' | 'md' | 'lg' | 'xl' }) {
  const uid = useId().replace(/:/g, '')
  const dims =
    size === 'sm'
      ? 'w-28 h-12'
      : size === 'xl'
        ? 'w-72 h-32'
        : size === 'lg'
          ? 'w-60 h-24'
          : 'w-48 h-20'

  return (
    <svg
      viewBox="0 0 220 92"
      className={`${dims} select-none overflow-visible`}
      role="img"
      aria-label="در حال استخراج و بارگذاری داده‌های معدن"
    >
      <defs>
        <linearGradient id={`gold-${uid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#fbd38d" />
          <stop offset="55%" stopColor="#efa73f" />
          <stop offset="100%" stopColor="#c77817" />
        </linearGradient>
        <linearGradient id={`steel-${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#475569" />
          <stop offset="100%" stopColor="#1e293b" />
        </linearGradient>
        <linearGradient id={`crimson-${uid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#ef4444" />
          <stop offset="100%" stopColor="#c92127" />
        </linearGradient>
      </defs>

      {/* خط زمین / ریل معدن */}
      <line
        x1="8"
        y1="82"
        x2="212"
        y2="82"
        className="stroke-ink-300 dark:stroke-slate-700"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      <g className="stroke-ink-200 dark:stroke-slate-700/80" strokeWidth="1.5">
        <line x1="20" y1="86" x2="36" y2="86" />
        <line x1="60" y1="86" x2="78" y2="86" />
        <line x1="104" y1="86" x2="122" y2="86" />
        <line x1="148" y1="86" x2="166" y2="86" />
        <line x1="186" y1="86" x2="202" y2="86" />
      </g>

      {/* قیف و سنگ‌شکن سمت راست (سمت ورودی) */}
      <g className="mining-crusher">
        {/* پایه‌های نگهدارنده سنگ‌شکن */}
        <path
          d="M160 82 L166 52 M200 82 L194 52"
          className="stroke-ink-600 dark:stroke-slate-400"
          strokeWidth="3.2"
          strokeLinecap="round"
        />
        {/* بدنه قیف سنگ‌شکن */}
        <polygon
          points="154,18 206,18 195,52 165,52"
          fill={`url(#steel-${uid})`}
          className="stroke-ink-800 dark:stroke-slate-300"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        {/* نوار هشدار طلایی روی سنگ‌شکن */}
        <rect x="163" y="25" width="34" height="4.5" rx="2" fill={`url(#gold-${uid})`} />
        {/* سنگ‌دانه در حال ریزش از دهانه سنگ‌شکن */}
        <polygon points="175,55 182,53 184,59 177,61" fill={`url(#gold-${uid})`} className="mining-ore-drop" />
        <circle cx="171" cy="59" r="2.1" fill="#c92127" className="mining-ore-drop-delayed" />
      </g>

      {/* نوار نقاله مورب از سنگ‌شکن به سمت واگن/سیلو */}
      <g>
        {/* سازه شاسی نوار */}
        <path
          d="M66 47 L166 64 L164 72 L64 55 Z"
          className="fill-ink-800/90 dark:fill-slate-800 stroke-ink-700 dark:stroke-slate-500"
          strokeWidth="1.5"
        />
        {/* خطوط متحرک روی نوار نقاله */}
        <line
          x1="68"
          y1="49"
          x2="164"
          y2="65"
          stroke="#efa73f"
          strokeWidth="2.5"
          strokeDasharray="6 6"
          className="mining-belt-track"
        />
        {/* غلطک‌های گردان نوار نقاله */}
        {[
          { cx: 68, cy: 52 },
          { cx: 100, cy: 57.5 },
          { cx: 132, cy: 63 },
          { cx: 164, cy: 68 },
        ].map((r, idx) => (
          <g key={idx} transform={`translate(${r.cx}, ${r.cy})`}>
            <circle r="4.5" className="fill-ink-200 dark:fill-slate-600 stroke-ink-700 dark:stroke-slate-300" strokeWidth="1.5" />
            <g className="mining-roller">
              <line x1="-2.5" y1="0" x2="2.5" y2="0" className="stroke-ink-800 dark:stroke-slate-200" strokeWidth="1.2" />
              <line x1="0" y1="-2.5" x2="0" y2="2.5" className="stroke-ink-800 dark:stroke-slate-200" strokeWidth="1.2" />
            </g>
          </g>
        ))}

        {/* سنگ‌های معدنی در حال حرکت از راست به چپ روی نوار */}
        <g className="mining-ore-ride-1">
          <polygon points="0,-5 6,-3 7,3 1,4 -4,1" fill={`url(#gold-${uid})`} stroke="#78350f" strokeWidth="0.9" />
        </g>
        <g className="mining-ore-ride-2">
          <polygon points="0,-4 5,-4 6,2 0,3 -3,0" fill="#94a3b8" className="stroke-ink-700 dark:stroke-slate-200" strokeWidth="0.9" />
        </g>
        <g className="mining-ore-ride-3">
          <polygon points="0,-4 4,-2 5,3 -1,3 -3,-1" fill={`url(#gold-${uid})`} stroke="#78350f" strokeWidth="0.9" />
        </g>
      </g>

      {/* واگن حمل سنگ معدن (سمت چپ - نقطه تخلیه و بارگیری) */}
      <g className="mining-cart">
        {/* کُپه کلوخه/ماده معدنی داخل واگن */}
        <path
          d="M16 54 Q26 42 36 47 Q47 40 56 54 Z"
          fill={`url(#gold-${uid})`}
          stroke="#b45309"
          strokeWidth="1.1"
        />
        {/* بدنه ذوزنقه‌ای واگن معدنی */}
        <polygon
          points="12,53 60,53 54,73 18,73"
          fill={`url(#steel-${uid})`}
          className="stroke-ink-800 dark:stroke-slate-300"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        {/* خط نشانگر قرمز صنعتی روی بدنه واگن */}
        <rect x="21" y="60" width="30" height="4" rx="2" fill={`url(#crimson-${uid})`} />
        {/* چرخ‌های واگن */}
        <g transform="translate(24, 76)">
          <circle r="5.5" className="fill-ink-900 dark:fill-slate-900 stroke-ink-400 dark:stroke-slate-300" strokeWidth="1.8" />
          <circle r="1.8" fill="#efa73f" />
        </g>
        <g transform="translate(48, 76)">
          <circle r="5.5" className="fill-ink-900 dark:fill-slate-900 stroke-ink-400 dark:stroke-slate-300" strokeWidth="1.8" />
          <circle r="1.8" fill="#efa73f" />
        </g>
      </g>

      {/* جرقه‌ها / ذرات غبار معدن هنگام خردایش */}
      <circle cx="52" cy="40" r="1.7" fill="#efa73f" className="mining-spark-1" />
      <circle cx="62" cy="36" r="1.3" fill="#f59e0b" className="mining-spark-2" />
      <circle cx="176" cy="14" r="1.6" fill="#efa73f" className="mining-spark-1" />
    </svg>
  )
}

export default function MiningLoader({
  label = 'در حال بارگذاری اطلاعات معدن...',
  sublabel,
  variant = 'card',
  className = '',
}: MiningLoaderProps) {
  if (variant === 'inline') {
    return (
      <div className={`inline-flex items-center gap-2.5 text-xs font-bold text-ink-600 dark:text-slate-300 ${className}`}>
        <MiningSceneSvg size="sm" />
        <span>{label}</span>
      </div>
    )
  }

  if (variant === 'bar') {
    return (
      <div
        className={`flex flex-wrap items-center justify-between gap-3 border-b border-amber-200/70 bg-gradient-to-l from-amber-50/80 via-white to-slate-50 px-4 py-2.5 dark:border-slate-700/80 dark:from-slate-800/90 dark:via-slate-900 dark:to-slate-900 ${className}`}
      >
        <div className="flex items-center gap-3">
          <MiningSceneSvg size="sm" />
          <div>
            <div className="text-xs font-extrabold text-ink-800 dark:text-slate-100">{label}</div>
            {sublabel && <div className="text-[11px] text-ink-500 dark:text-slate-400">{sublabel}</div>}
          </div>
        </div>
        <div className="h-1.5 w-28 overflow-hidden rounded-full bg-amber-100 dark:bg-slate-700">
          <div className="mining-progress-bar h-full w-1/2 rounded-full bg-gradient-to-r from-[#efa73f] via-[#f59e0b] to-[#c92127]" />
        </div>
      </div>
    )
  }

  return (
    <div
      className={`flex flex-col items-center justify-center gap-3 ${
        variant === 'page' ? 'min-h-[380px]' : 'py-16'
      } ${className}`}
    >
      <div className="flex flex-col items-center gap-3 rounded-3xl border border-amber-200/80 bg-white/95 px-10 py-8 text-center shadow-2xl backdrop-blur-md dark:border-slate-700/80 dark:bg-slate-900/95">
        <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1 shadow-2xs dark:border-slate-700">
          <img src="/madanco-logo.png" alt="معدنکو" className="h-6 w-14 scale-125 object-contain" />
          <span className="text-xs font-black text-ink-900">معدنکو</span>
        </div>
        <MiningSceneSvg size={variant === 'page' ? 'xl' : 'lg'} />
        <div className="text-base font-extrabold text-ink-800 dark:text-slate-100">{label}</div>
        {sublabel && <div className="text-xs text-ink-500 dark:text-slate-400">{sublabel}</div>}
        <div className="mt-1 h-2 w-56 overflow-hidden rounded-full bg-ink-100 dark:bg-slate-800">
          <div className="mining-progress-bar h-full w-1/2 rounded-full bg-gradient-to-r from-[#efa73f] via-[#f59e0b] to-[#c92127]" />
        </div>
      </div>
    </div>
  )
}

/** ویجت لودینگ مرکزی با پس‌زمینه بلور هنگام ارتباط و بارگذاری از پایگاه داده */
export function GlobalMiningRequestLoader() {
  const [state, setState] = useState({ active: 0, visible: false })

  useEffect(() => subscribeDbLoading(setState), [])

  if (!state.visible) return null

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-[140] flex items-center justify-center bg-[#0f1821]/25 p-4 backdrop-blur-[5px] animate-fade-in dark:bg-slate-950/55"
      aria-live="polite"
      aria-busy="true"
    >
      <div className="flex w-full max-w-sm flex-col items-center gap-3 rounded-3xl border border-[#efa73f]/65 bg-white/95 px-8 py-7 text-center shadow-2xl backdrop-blur-xl dark:border-amber-500/40 dark:bg-slate-900/95">
        <MiningSceneSvg size="xl" />
        <div className="space-y-1">
          <div className="flex items-center justify-center gap-2 text-base font-black text-ink-900 dark:text-white">
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#efa73f] animate-ping" />
            <span>در حال بارگذاری و استخراج داده...</span>
          </div>
          <div className="text-xs font-medium text-ink-500 dark:text-slate-400">
            ارتباط با پایگاه داده{state.active > 1 ? ` (${state.active} درخواست فعال)` : ''}
          </div>
        </div>
        <div className="mt-1 h-2 w-full max-w-[230px] overflow-hidden rounded-full bg-ink-100 dark:bg-slate-800">
          <div className="mining-progress-bar h-full w-1/2 rounded-full bg-gradient-to-r from-[#efa73f] via-[#f59e0b] to-[#c92127]" />
        </div>
      </div>
    </div>
  )
}
