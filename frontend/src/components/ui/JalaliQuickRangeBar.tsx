import { Calendar, ChevronLeft, ChevronRight, Layers } from 'lucide-react'
import {
  currentJalaliYM,
  detectJalaliPeriod,
  jalaliMonthRange,
  jalaliQuarterRange,
  jalaliYearRange,
  PERSIAN_MONTHS,
  rollingJalaliMonthsRange,
  shiftJalaliMonth,
  shiftJalaliQuarter,
  toFaDigits,
} from '../../utils'

interface Props {
  dateFrom?: string
  dateTo?: string
  onChangeRange: (dateFrom: string, dateTo: string) => void
  onResetAll?: () => void
  compact?: boolean
}

export default function JalaliQuickRangeBar({
  dateFrom,
  dateTo,
  onChangeRange,
  onResetAll,
  compact = false,
}: Props) {
  const cur = currentJalaliYM()
  const prevM = shiftJalaliMonth(cur.jy, cur.jm, -1)
  const curQ = (Math.floor((cur.jm - 1) / 3) + 1) as 1 | 2 | 3 | 4
  const prevQ = shiftJalaliQuarter(cur.jy, curQ, -1)
  const period = detectJalaliPeriod(dateFrom, dateTo)

  const applyRange = (r: { date_from: string; date_to: string }) => {
    onChangeRange(r.date_from, r.date_to)
  }

  // محور گام‌به‌گام (ماه یا سه‌ماهه فعال، در غیر این صورت ماه جاری)
  const stepPeriod = (delta: -1 | 1) => {
    if (period.kind === 'quarter') {
      const next = shiftJalaliQuarter(period.jy, period.q, delta)
      applyRange(jalaliQuarterRange(next.jy, next.q))
      return
    }
    if (period.kind === 'year') {
      applyRange(jalaliYearRange(period.jy + delta))
      return
    }
    const base = period.kind === 'month' ? { jy: period.jy, jm: period.jm } : cur
    const next = shiftJalaliMonth(base.jy, base.jm, delta)
    applyRange(jalaliMonthRange(next.jy, next.jm))
  }

  const stepperLabel =
    period.kind === 'month' || period.kind === 'quarter' || period.kind === 'year' || period.kind === 'rolling3'
      ? period.label
      : `${PERSIAN_MONTHS[cur.jm - 1]} ${toFaDigits(cur.jy)}`

  const chipCls = (active: boolean) =>
    `inline-flex h-8 items-center gap-1 rounded-xl px-2.5 text-xs font-bold transition whitespace-nowrap ${
      active
        ? 'bg-brand-600 text-white shadow-sm dark:bg-brand-500'
        : 'border border-ink-200/80 bg-white text-ink-700 hover:border-brand-300 hover:bg-brand-50/60 hover:text-brand-700 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-200 dark:hover:border-brand-700 dark:hover:bg-slate-800'
    }`

  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${compact ? '' : 'w-full border-t border-ink-100/80 pt-2.5 dark:border-slate-700/60'}`}>
      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-ink-500 dark:text-slate-400 ml-1">
        <Calendar className="h-3.5 w-3.5 text-brand-500" />
        بازه آماده:
      </span>

      {/* ماه جاری / ماه قبل */}
      <button
        type="button"
        className={chipCls(period.kind === 'month' && period.isCurrent)}
        onClick={() => applyRange(jalaliMonthRange(cur.jy, cur.jm))}
        title="از اول تا پایان ماه شمسی جاری"
      >
        این ماه
      </button>
      <button
        type="button"
        className={chipCls(period.kind === 'month' && period.isPrev)}
        onClick={() => applyRange(jalaliMonthRange(prevM.jy, prevM.jm))}
        title="از اول تا پایان ماه شمسی قبل"
      >
        ماه قبل
      </button>

      {/* پیمایش جلو / عقب بین ماه‌ها (یا سه‌ماهه/سال در حالت فعال) */}
      <div
        className="inline-flex h-8 items-center overflow-hidden rounded-xl border border-ink-200/90 bg-ink-50/70 dark:border-slate-700 dark:bg-slate-800/80"
        title="حرکت سریع روی دوره‌ها (ماه/سه‌ماهه قبل و بعد)"
      >
        <button
          type="button"
          onClick={() => stepPeriod(-1)}
          className="flex h-full items-center gap-0.5 px-2 text-xs font-bold text-ink-600 transition hover:bg-white hover:text-brand-700 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-brand-300"
          title={period.kind === 'quarter' ? 'سه‌ماهه قبل' : period.kind === 'year' ? 'سال قبل' : 'ماه قبل'}
        >
          <ChevronRight className="h-3.5 w-3.5" />
          <span className="hidden sm:inline text-[11px]">قبل</span>
        </button>
        <span className="border-x border-ink-200/80 bg-white px-2.5 py-1 text-xs font-extrabold text-ink-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 whitespace-nowrap">
          {stepperLabel}
        </span>
        <button
          type="button"
          onClick={() => stepPeriod(1)}
          className="flex h-full items-center gap-0.5 px-2 text-xs font-bold text-ink-600 transition hover:bg-white hover:text-brand-700 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-brand-300"
          title={period.kind === 'quarter' ? 'سه‌ماهه بعد' : period.kind === 'year' ? 'سال بعد' : 'ماه بعد'}
        >
          <span className="hidden sm:inline text-[11px]">بعد</span>
          <ChevronLeft className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* دوره‌های سه‌ماهه و سال */}
      <button
        type="button"
        className={chipCls(period.kind === 'quarter' && period.isCurrent)}
        onClick={() => applyRange(jalaliQuarterRange(cur.jy, curQ))}
        title="کل فصل جاری (۳ ماهه شمسی)"
      >
        <Layers className="h-3 w-3 opacity-80" />
        سه‌ماهه جاری
      </button>
      <button
        type="button"
        className={chipCls(period.kind === 'quarter' && period.isPrev)}
        onClick={() => applyRange(jalaliQuarterRange(prevQ.jy, prevQ.q))}
        title="کل فصل قبل (۳ ماهه شمسی)"
      >
        سه‌ماهه قبل
      </button>
      <button
        type="button"
        className={chipCls(period.kind === 'rolling3')}
        onClick={() => applyRange(rollingJalaliMonthsRange(3))}
        title="سه ماه اخیر منتهی به پایان ماه جاری"
      >
        ۳ ماه اخیر
      </button>
      <button
        type="button"
        className={chipCls(period.kind === 'year' && period.isCurrent)}
        onClick={() => applyRange(jalaliYearRange(cur.jy))}
        title="از اول فروردین تا پایان اسفند امسال"
      >
        کل امسال
      </button>

      {onResetAll && (
        <button
          type="button"
          className={chipCls(period.kind === 'all')}
          onClick={onResetAll}
          title="حذف محدودیت تاریخ و نمایش همه سوابق"
        >
          همه تاریخ‌ها
        </button>
      )}
    </div>
  )
}
