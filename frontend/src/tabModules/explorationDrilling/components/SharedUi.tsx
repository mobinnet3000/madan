import type { ReactNode } from 'react'
import { RotateCcw } from 'lucide-react'
import JalaliDateInput from '../../../components/ui/JalaliDateInput'
import JalaliQuickRangeBar from '../../../components/ui/JalaliQuickRangeBar'
import type { DrillingFilterState, ExplorationBootstrap } from '../types'
import { EMPTY_FILTERS } from '../types'

export function KpiCard({
  label,
  value,
  unit,
  sub,
  icon,
  tone = 'default',
}: {
  label: string
  value: string | number
  unit?: string
  sub?: string
  icon?: ReactNode
  tone?: 'default' | 'emerald' | 'amber' | 'rose' | 'sky' | 'violet'
}) {
  const toneRing: Record<string, string> = {
    default: 'text-[#0f1821] dark:text-white',
    emerald: 'text-emerald-700 dark:text-emerald-400',
    amber: 'text-amber-700 dark:text-amber-400',
    rose: 'text-rose-700 dark:text-rose-400',
    sky: 'text-sky-700 dark:text-sky-400',
    violet: 'text-violet-700 dark:text-violet-400',
  }
  const iconBg: Record<string, string> = {
    default: 'bg-[#fae8ce]/80 text-[#935a1a] dark:bg-slate-800 dark:text-[#efa73f]',
    emerald: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400',
    amber: 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-400',
    rose: 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-400',
    sky: 'bg-sky-50 text-sky-700 dark:bg-sky-950/50 dark:text-sky-400',
    violet: 'bg-violet-50 text-violet-700 dark:bg-violet-950/50 dark:text-violet-400',
  }
  return (
    <div className="card p-4 transition hover:shadow-md">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 truncate">{label}</p>
          <div className="mt-1.5 flex items-baseline gap-1.5 flex-wrap">
            <span className={`text-xl font-black tabular-nums ${toneRing[tone]}`} dir="ltr">
              {value}
            </span>
            {unit && <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">{unit}</span>}
          </div>
          {sub && <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 truncate">{sub}</p>}
        </div>
        {icon && (
          <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${iconBg[tone]}`}>
            {icon}
          </div>
        )}
      </div>
    </div>
  )
}

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  const styles: Record<string, string> = {
    active: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900',
    in_progress: 'bg-sky-50 text-sky-700 ring-1 ring-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:ring-sky-900',
    completed: 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900',
    approved: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900',
    reviewed: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900',
    corrected: 'bg-violet-50 text-violet-700 ring-1 ring-violet-200 dark:bg-violet-950/40 dark:text-violet-300 dark:ring-violet-900',
    submitted: 'bg-amber-50 text-amber-800 ring-1 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-900',
    pending: 'bg-amber-50 text-amber-800 ring-1 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-900',
    planned: 'bg-slate-100 text-slate-700 ring-1 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700',
    draft: 'bg-slate-100 text-slate-600 ring-1 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700',
    standby: 'bg-amber-50 text-amber-700 ring-1 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-900',
    suspended: 'bg-orange-50 text-orange-700 ring-1 ring-orange-200 dark:bg-orange-950/40 dark:text-orange-300 dark:ring-orange-900',
    maintenance: 'bg-orange-50 text-orange-700 ring-1 ring-orange-200 dark:bg-orange-950/40 dark:text-orange-300 dark:ring-orange-900',
    rejected: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:ring-rose-900',
    cancelled: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:ring-rose-900',
    archived: 'bg-slate-200 text-slate-700 ring-1 ring-slate-300 dark:bg-slate-800 dark:text-slate-400 dark:ring-slate-700',
    decommissioned: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:ring-rose-900',
  }
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold whitespace-nowrap ${styles[status] || styles.planned}`}>
      {label || status}
    </span>
  )
}

export function DataOriginTag({ kind }: { kind: 'manual' | 'calculated' }) {
  if (kind === 'calculated') {
    return (
      <span className="inline-flex items-center rounded-md bg-sky-50 px-1.5 py-0.5 text-[10px] font-bold text-sky-700 ring-1 ring-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:ring-sky-900">
        محاسبه خودکار
      </span>
    )
  }
  return (
    <span className="inline-flex items-center rounded-md bg-[#fae8ce]/80 px-1.5 py-0.5 text-[10px] font-bold text-[#935a1a] ring-1 ring-[#e4ddd2] dark:bg-slate-800 dark:text-amber-300 dark:ring-slate-700">
      ورودی دستی
    </span>
  )
}

export function fmtNum(val: number | string | null | undefined, digits = 2): string {
  if (val === null || val === undefined || val === '') return '—'
  const n = Number(val)
  if (Number.isNaN(n)) return '—'
  return n.toLocaleString('fa-IR', { maximumFractionDigits: digits })
}

export function fmtMoney(val: number | string | null | undefined, currency = 'تومان'): string {
  if (val === null || val === undefined || val === '') return '—'
  const n = Number(val)
  if (Number.isNaN(n)) return '—'
  return `${Math.round(n).toLocaleString('fa-IR')} ${currency}`
}

export function DrillingFilterBar({
  bootstrap,
  filters,
  onChange,
  showGranularity = true,
  showHole = true,
  showShift = true,
  showDateRange = true,
}: {
  bootstrap: ExplorationBootstrap
  filters: DrillingFilterState
  onChange: (next: DrillingFilterState) => void
  showGranularity?: boolean
  showHole?: boolean
  showShift?: boolean
  showDateRange?: boolean
}) {
  const visibleHoles = filters.project
    ? bootstrap.drill_holes.filter((h) => String(h.project) === filters.project)
    : bootstrap.drill_holes

  const set = (k: keyof DrillingFilterState, v: string) => {
    const next = { ...filters, [k]: v }
    if (k === 'project') next.drill_hole = ''
    onChange(next)
  }

  return (
    <div className="card p-4 space-y-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
        <div>
          <label className="label">پروژه اکتشافی</label>
          <select className="input" value={filters.project} onChange={(e) => set('project', e.target.value)}>
            <option value="">همه پروژه‌ها</option>
            {bootstrap.projects.filter((p) => !p.is_archived).map((p) => (
              <option key={p.id} value={p.id}>
                {p.code} — {p.name}
              </option>
            ))}
          </select>
        </div>

        {showHole && (
          <div>
            <label className="label">گمانه</label>
            <select className="input" value={filters.drill_hole} onChange={(e) => set('drill_hole', e.target.value)}>
              <option value="">همه گمانه‌ها</option>
              {visibleHoles.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.hole_code} ({h.project_code})
                </option>
              ))}
            </select>
          </div>
        )}

        <div>
          <label className="label">دستگاه حفاری</label>
          <select className="input" value={filters.equipment} onChange={(e) => set('equipment', e.target.value)}>
            <option value="">همه دستگاه‌ها</option>
            {bootstrap.equipments.map((eq) => (
              <option key={eq.id} value={eq.id}>
                {eq.code} — {eq.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="label">پیمانکار</label>
          <select className="input" value={filters.contractor} onChange={(e) => set('contractor', e.target.value)}>
            <option value="">همه پیمانکاران</option>
            {bootstrap.contractors.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        {showShift && (
          <div>
            <label className="label">شیفت</label>
            <select className="input" value={filters.shift} onChange={(e) => set('shift', e.target.value)}>
              <option value="">همه شیفت‌ها</option>
              {bootstrap.shift_options.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
        )}

        {showGranularity && (
          <div>
            <label className="label">دوره تجمیع نمودار</label>
            <select
              className="input"
              value={filters.granularity}
              onChange={(e) => onChange({ ...filters, granularity: e.target.value as DrillingFilterState['granularity'] })}
            >
              <option value="daily">روزانه</option>
              <option value="weekly">هفتگی</option>
              <option value="monthly">ماهانه</option>
            </select>
          </div>
        )}
      </div>

      {showDateRange && (
        <div className="flex flex-wrap items-end gap-3 pt-1">
          <div className="w-44">
            <label className="label">از تاریخ (شمسی)</label>
            <JalaliDateInput value={filters.date_from} onChange={(iso) => set('date_from', iso)} />
          </div>
          <div className="w-44">
            <label className="label">تا تاریخ (شمسی)</label>
            <JalaliDateInput value={filters.date_to} onChange={(iso) => set('date_to', iso)} />
          </div>
          <button
            type="button"
            className="btn-ghost h-10 text-xs"
            onClick={() => onChange({ ...EMPTY_FILTERS })}
          >
            <RotateCcw className="h-3.5 w-3.5" /> پاک‌سازی فیلترها
          </button>
          <div className="w-full">
            <JalaliQuickRangeBar
              dateFrom={filters.date_from}
              dateTo={filters.date_to}
              onChangeRange={(df, dt) => onChange({ ...filters, date_from: df, date_to: dt })}
            />
          </div>
        </div>
      )}
    </div>
  )
}
