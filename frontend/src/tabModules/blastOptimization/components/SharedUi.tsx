import type { ReactNode } from 'react'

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
            <span className={`text-xl font-black tabular-nums ${toneVal[tone]}`} dir="ltr">
              {value}
            </span>
            {unit && <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">{unit}</span>}
          </div>
          {sub && <p className="mt-1 truncate text-[11px] text-slate-500 dark:text-slate-400">{sub}</p>}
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
    completed: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300',
    high_confidence: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300',
    suitable: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300',
    active: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300',
    verified_ground_truth: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300',
    expert_validated: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300',
    included_in_dataset: 'bg-sky-50 text-sky-700 ring-1 ring-sky-200 dark:bg-sky-950/40 dark:text-sky-300',
    processing: 'bg-sky-50 text-sky-700 ring-1 ring-sky-200 dark:bg-sky-950/40 dark:text-sky-300',
    queued: 'bg-sky-50 text-sky-700 ring-1 ring-sky-200 dark:bg-sky-950/40 dark:text-sky-300',
    approved: 'bg-sky-50 text-sky-700 ring-1 ring-sky-200 dark:bg-sky-950/40 dark:text-sky-300',
    medium_confidence: 'bg-amber-50 text-amber-800 ring-1 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300',
    marginal_warning: 'bg-amber-50 text-amber-800 ring-1 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300',
    marginal_fine: 'bg-sky-50 text-sky-700 ring-1 ring-sky-200 dark:bg-sky-950/40 dark:text-sky-300',
    selected_for_review: 'bg-amber-50 text-amber-800 ring-1 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300',
    unverified_prediction: 'bg-amber-50 text-amber-800 ring-1 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300',
    low_confidence: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200 dark:bg-rose-950/40 dark:text-rose-300',
    unsuitable_oversize: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200 dark:bg-rose-950/40 dark:text-rose-300',
    analysis_unavailable: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200 dark:bg-rose-950/40 dark:text-rose-300',
    failed: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200 dark:bg-rose-950/40 dark:text-rose-300',
    rejected: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200 dark:bg-rose-950/40 dark:text-rose-300',
    opted_out: 'bg-slate-100 text-slate-700 ring-1 ring-slate-200 dark:bg-slate-800 dark:text-slate-300',
    fine: 'bg-sky-50 text-sky-700 ring-1 ring-sky-200 dark:bg-sky-950/40 dark:text-sky-300',
    medium: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300',
    coarse: 'bg-amber-50 text-amber-800 ring-1 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300',
    oversize: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200 dark:bg-rose-950/40 dark:text-rose-300',
  }
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold whitespace-nowrap ${
        styles[status] || 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
      }`}
    >
      {label || status}
    </span>
  )
}

export function fmtNum(val: number | string | null | undefined, digits = 1): string {
  if (val === null || val === undefined || val === '') return '—'
  const n = Number(val)
  if (Number.isNaN(n)) return '—'
  return n.toLocaleString('fa-IR', { maximumFractionDigits: digits })
}

export function fmtBytes(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function riskLabelFa(risk?: string): { text: string; cls: string } {
  if (risk === 'low') return { text: 'پایین', cls: 'text-emerald-700 dark:text-emerald-400' }
  if (risk === 'high') return { text: 'بالا', cls: 'text-rose-700 dark:text-rose-400' }
  return { text: 'متوسط', cls: 'text-amber-700 dark:text-amber-400' }
}
