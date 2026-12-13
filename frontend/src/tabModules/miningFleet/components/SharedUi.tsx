import type { ReactNode } from 'react'
import { RotateCcw } from 'lucide-react'
import JalaliDateInput from '../../../components/ui/JalaliDateInput'
import JalaliQuickRangeBar from '../../../components/ui/JalaliQuickRangeBar'
import type { FleetBootstrap, FleetFilterState } from '../types'
import { EMPTY_FLEET_FILTERS } from '../types'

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
  const toneVal: Record<string, string> = {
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
          <p className="truncate text-[11px] font-bold text-slate-500 dark:text-slate-400">{label}</p>
          <div className="mt-1.5 flex flex-wrap items-baseline gap-1.5">
            <span className={`text-xl font-black tabular-nums ${toneVal[tone]}`} dir="ltr">{value}</span>
            {unit && <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">{unit}</span>}
          </div>
          {sub && <p className="mt-1 truncate text-[11px] text-slate-500 dark:text-slate-400">{sub}</p>}
        </div>
        {icon && <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${iconBg[tone]}`}>{icon}</div>}
      </div>
    </div>
  )
}

export function StatusPill({ status, label }: { status: string; label?: string }) {
  const map: Record<string, string> = {
    active: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300',
    operating: 'bg-sky-50 text-sky-700 ring-1 ring-sky-200 dark:bg-sky-950/40 dark:text-sky-300',
    approved: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300',
    balanced: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300',
    idle: 'bg-amber-50 text-amber-800 ring-1 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300',
    submitted: 'bg-amber-50 text-amber-800 ring-1 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300',
    under_maintenance: 'bg-orange-50 text-orange-700 ring-1 ring-orange-200 dark:bg-orange-950/40 dark:text-orange-300',
    under_trucked: 'bg-amber-50 text-amber-800 ring-1 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300',
    over_trucked: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200 dark:bg-rose-950/40 dark:text-rose-300',
    out_of_service: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200 dark:bg-rose-950/40 dark:text-rose-300',
    rejected: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200 dark:bg-rose-950/40 dark:text-rose-300',
    manual: 'bg-[#fae8ce]/80 text-[#935a1a] ring-1 ring-[#e4ddd2] dark:bg-slate-800 dark:text-amber-300',
  }
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold whitespace-nowrap ${map[status] || 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'}`}>
      {label || status}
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

export function FleetFilterBar({
  bootstrap,
  filters,
  onChange,
  showGranularity = true,
  showLocations = true,
  showMaterial = true,
  showOperator = true,
}: {
  bootstrap: FleetBootstrap
  filters: FleetFilterState
  onChange: (next: FleetFilterState) => void
  showGranularity?: boolean
  showLocations?: boolean
  showMaterial?: boolean
  showOperator?: boolean
}) {
  const set = (k: keyof FleetFilterState, v: string) => onChange({ ...filters, [k]: v })
  const loadingLocs = bootstrap.locations.filter((l) => l.location_type === 'loading_point' || l.location_type === 'area')
  const dumpingLocs = bootstrap.locations.filter((l) => l.location_type === 'dumping_point' || l.location_type === 'stockpile' || l.location_type === 'processing_plant')

  return (
    <div className="card p-4 space-y-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
        <div>
          <label className="label">تجهیز ناوگان</label>
          <select className="input" value={filters.equipment} onChange={(e) => set('equipment', e.target.value)}>
            <option value="">همه تجهیزات</option>
            {bootstrap.equipments.filter((e) => !e.is_archived).map((e) => (
              <option key={e.id} value={e.id}>{e.equipment_code} — {e.name}</option>
            ))}
          </select>
        </div>

        <div>
          <label className="label">دسته تجهیز</label>
          <select className="input" value={filters.equipment_category} onChange={(e) => set('equipment_category', e.target.value)}>
            <option value="">همه دسته‌ها</option>
            {bootstrap.choices.equipment_categories.map((c) => (
              <option key={c.value} value={c.value}>{c.label}</option>
            ))}
          </select>
        </div>

        <div>
          <label className="label">شیفت</label>
          <select className="input" value={filters.shift} onChange={(e) => set('shift', e.target.value)}>
            <option value="">همه شیفت‌ها</option>
            {bootstrap.shift_options.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>

        {showMaterial && (
          <div>
            <label className="label">نوع ماده معدنی</label>
            <select className="input" value={filters.material_category} onChange={(e) => set('material_category', e.target.value)}>
              <option value="">همه مواد</option>
              {bootstrap.material_categories.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select>
          </div>
        )}

        {showLocations && (
          <>
            <div>
              <label className="label">نقطه بارگیری</label>
              <select className="input" value={filters.loading_location} onChange={(e) => set('loading_location', e.target.value)}>
                <option value="">همه نقاط بارگیری</option>
                {loadingLocs.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </div>
            <div>
              <label className="label">نقطه تخلیه</label>
              <select className="input" value={filters.dumping_location} onChange={(e) => set('dumping_location', e.target.value)}>
                <option value="">همه نقاط تخلیه</option>
                {dumpingLocs.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </div>
          </>
        )}

        {showOperator && (
          <div>
            <label className="label">اپراتور</label>
            <input className="input" placeholder="جستجوی نام اپراتور..." value={filters.operator} onChange={(e) => set('operator', e.target.value)} />
          </div>
        )}

        {showGranularity && (
          <div>
            <label className="label">دوره تجمیع</label>
            <select className="input" value={filters.granularity} onChange={(e) => onChange({ ...filters, granularity: e.target.value as FleetFilterState['granularity'] })}>
              <option value="daily">روزانه</option>
              <option value="weekly">هفتگی</option>
              <option value="monthly">ماهانه</option>
            </select>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-end gap-3 pt-1">
        <div className="w-44">
          <label className="label">از تاریخ (شمسی)</label>
          <JalaliDateInput value={filters.date_from} onChange={(iso) => set('date_from', iso)} />
        </div>
        <div className="w-44">
          <label className="label">تا تاریخ (شمسی)</label>
          <JalaliDateInput value={filters.date_to} onChange={(iso) => set('date_to', iso)} />
        </div>
        <button type="button" className="btn-ghost h-10 text-xs" onClick={() => onChange({ ...EMPTY_FLEET_FILTERS })}>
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
    </div>
  )
}
