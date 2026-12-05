import { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Copy,
  CopyPlus,
  Eye,
  EyeOff,
  Filter,
  Grid2x2,
  List,
  Loader2,
  Play,
  Plus,
  Sparkles,
  Table as TableIcon,
  Trash2,
  Wand2,
  X,
} from 'lucide-react'
import { previewFactoryTabWidget } from '../../api/factoryTabs'
import {
  clearCopiedKpiCard,
  cloneJson,
  copyKpiCardToClipboard,
  getCopiedKpiCard,
  subscribeCopiedKpiCard,
  type CopiedKpiCardPayload,
} from '../../features/widgetClipboard'
import { formatNumber } from '../../utils'
import type {
  FilterRule,
  KpiDisplayConfig,
  KpiOperationStep,
  ReportKpiCard,
} from '../../types'
import FilterRuleEditor, { type FilterFieldOption } from './FilterRuleEditor'

const AGGS = ['sum', 'avg', 'min', 'max', 'count'] as const
const AGG_LABEL: Record<string, string> = {
  sum: 'جمع',
  avg: 'میانگین',
  min: 'کمینه',
  max: 'بیشینه',
  count: 'تعداد',
}

export interface KpiCardState {
  key: string
  kind: 'count' | 'stat' | 'metric' | 'formula'
  label: string
  unit?: string
  field: string
  stat: string
  sub: string[]
  metric: string
  formula?: string
  on_error?: 'empty' | 'zero' | 'custom' | 'error'
  error_value?: string
  error_message?: string
  rules?: FilterRule[]
  match?: 'all' | 'any'
  search?: string
  operations?: KpiOperationStep[]
  hidden?: boolean
  col_span?: 1 | 2
}

export interface KpiWidgetDraft {
  cards: KpiCardState[]
  display: KpiDisplayConfig
  rules: FilterRule[]
  match: 'all' | 'any'
  search: string
}

export const nextKpiCardKey = (cards: { key?: string }[]) => {
  const used = new Set(cards.map((c) => c.key).filter(Boolean))
  let n = cards.length + 1
  while (used.has(`k${n}`)) n += 1
  return `k${n}`
}

export const emptyKpiCard = (key = 'k1'): KpiCardState => ({
  key,
  kind: 'stat',
  label: '',
  unit: '',
  field: '',
  stat: 'sum',
  sub: ['avg', 'min', 'max'],
  metric: '',
  formula: '',
  on_error: 'empty',
  error_value: '',
  error_message: '',
  rules: [],
  match: 'all',
  search: '',
  operations: [],
  hidden: false,
  col_span: 1,
})

export function parseKpiWidgetConfig(raw: Record<string, unknown> | undefined): KpiWidgetDraft {
  const c = raw ?? {}
  const cards = (c.cards as Partial<KpiCardState>[] | undefined) ?? []
  const mapped: KpiCardState[] = cards.length
    ? cards.map((x, i) => ({
        ...emptyKpiCard(`k${i + 1}`),
        ...x,
        key: x.key || `k${i + 1}`,
        sub: [...(x.sub ?? [])],
        rules: [...(x.rules ?? [])],
        match: x.match === 'any' ? 'any' : 'all',
        search: String(x.search ?? ''),
        formula: String(x.formula ?? ''),
        unit: String(x.unit ?? ''),
        on_error: (x.on_error ?? 'empty') as KpiCardState['on_error'],
        error_value: String(x.error_value ?? ''),
        error_message: String(x.error_message ?? ''),
        operations: (x.operations ?? []).map((st) => ({
          ...st,
          rules: [...(st.rules ?? [])],
          match: st.match === 'any' ? 'any' : 'all',
          search: String(st.search ?? ''),
        })),
        hidden: Boolean(x.hidden),
        col_span: x.col_span === 2 ? 2 : 1,
      }))
    : [emptyKpiCard('k1')]

  const dispRaw = (c.display as KpiDisplayConfig | undefined) ?? {}
  return {
    cards: mapped,
    display: {
      layout_mode: dispRaw.layout_mode ?? 'grid',
      columns: dispRaw.columns ?? 'auto',
      table_orientation: dispRaw.table_orientation ?? 'rows',
      show_sub_stats: dispRaw.show_sub_stats !== false,
    },
    rules: [...((c.rules as FilterRule[] | undefined) ?? [])],
    match: c.match === 'any' ? 'any' : 'all',
    search: String(c.search ?? ''),
  }
}

export function buildKpiWidgetConfig(draft: KpiWidgetDraft): Record<string, unknown> {
  const cards = draft.cards.map((c, idx) => {
    const cardKey = (c.key || `k${idx + 1}`).trim()
    const base =
      c.kind === 'count'
        ? { key: cardKey, kind: 'count', label: c.label || 'تعداد رکورد' }
        : c.kind === 'metric'
          ? { key: cardKey, kind: 'metric', label: c.label || c.metric, metric: c.metric }
          : c.kind === 'formula'
            ? {
                key: cardKey,
                kind: 'formula',
                label: c.label || `فرمول ${cardKey}`,
                formula: (c.formula ?? '').trim(),
              }
            : { key: cardKey, kind: 'stat', label: c.label, field: c.field, stat: c.stat, sub_stats: c.sub }

    const cleanOps = (c.operations ?? []).map((st) => {
      const s: Record<string, unknown> = { op: st.op, source: st.source }
      if (st.source === 'number') s.value = Number(st.value ?? 0)
      else if (st.source === 'field') {
        s.field = st.field ?? ''
        s.stat = st.stat ?? 'sum'
        s.scope = st.scope ?? 'card'
      } else if (st.source === 'card') {
        s.card_key = st.card_key ?? ''
      } else if (st.source === 'metric') {
        s.metric = st.metric ?? ''
        s.scope = st.scope ?? 'card'
      } else {
        s.scope = st.scope ?? 'card'
      }
      if ((st.scope ?? 'card') === 'custom' && st.source !== 'number' && st.source !== 'card') {
        if (st.rules?.length) {
          s.rules = st.rules
          s.match = st.match ?? 'all'
        }
        if ((st.search ?? '').trim()) s.search = st.search!.trim()
      }
      return s
    })

    const hasRules = (c.rules?.length ?? 0) > 0
    const searchTrim = (c.search ?? '').trim()
    const unitTrim = (c.unit ?? '').trim()
    const out: Record<string, unknown> = {
      ...base,
      ...(unitTrim ? { unit: unitTrim } : {}),
      ...(hasRules ? { rules: c.rules, match: c.match ?? 'all' } : {}),
      ...(searchTrim ? { search: searchTrim } : {}),
      ...(c.hidden ? { hidden: true } : {}),
      ...(c.col_span === 2 ? { col_span: 2 } : {}),
      ...(cleanOps.length ? { operations: cleanOps } : {}),
    }
    if (c.kind === 'formula' || cleanOps.length > 0) {
      out.on_error = c.on_error ?? 'empty'
      if (out.on_error === 'custom') out.error_value = (c.error_value ?? '').trim()
      if (out.on_error === 'error' && (c.error_message ?? '').trim()) {
        out.error_message = (c.error_message ?? '').trim()
      }
    }
    return out
  })

  const res: Record<string, unknown> = { cards }
  const d = draft.display
  const showSub = d.show_sub_stats !== false
  if (
    d.layout_mode !== 'grid' ||
    (d.columns && d.columns !== 'auto') ||
    (d.table_orientation && d.table_orientation !== 'rows') ||
    !showSub
  ) {
    res.display = {
      layout_mode: d.layout_mode ?? 'grid',
      ...(d.columns && d.columns !== 'auto' ? { columns: d.columns } : {}),
      ...(d.table_orientation && d.table_orientation !== 'rows' ? { table_orientation: d.table_orientation } : {}),
      ...(!showSub ? { show_sub_stats: false } : {}),
    }
  }
  if (draft.rules.length > 0) {
    res.rules = draft.rules
    res.match = draft.match
  }
  if (draft.search.trim()) res.search = draft.search.trim()
  return res
}

function escapeStrLiteral(raw: string): string {
  const s = raw.trim()
  if (s !== '' && /^-?\d+(\.\d+)?$/.test(s)) return s
  return `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}

function ruleListToFormulaConds(rules: FilterRule[] | undefined): string[] {
  if (!rules?.length) return []
  const opMap: Record<string, string> = {
    eq: '==',
    neq: '!=',
    gt: '>',
    gte: '>=',
    lt: '<',
    lte: '<=',
  }
  const out: string[] = []
  for (const r of rules) {
    const sym = opMap[r.op]
    if (!sym || !r.field) continue
    out.push(`${r.field} ${sym} ${escapeStrLiteral(r.value ?? '')}`)
  }
  return out
}

function cardToFormulaExpr(
  c: KpiCardState,
  numericRefs: { ref: string; label: string }[],
): string {
  let baseExpr = '0'
  if (c.kind === 'formula') {
    baseExpr = (c.formula ?? '').trim() || '0'
  } else if (c.kind === 'count') {
    const conds = ruleListToFormulaConds(c.rules)
    baseExpr = conds.length ? `agg_count(${conds.join(', ')})` : 'record_count'
  } else if (c.kind === 'metric') {
    baseExpr = c.metric || '0'
  } else {
    const f = c.field || numericRefs[0]?.ref || ''
    const st = c.stat || 'sum'
    const conds = ruleListToFormulaConds(c.rules)
    if (conds.length && st !== 'count') {
      baseExpr = `agg_${st}(${f}, ${conds.join(', ')})`
    } else if (conds.length && st === 'count') {
      baseExpr = `agg_count(${conds.join(', ')})`
    } else {
      baseExpr = `${f}__${st}`
    }
  }
  let expr = baseExpr
  for (const opItem of c.operations ?? []) {
    let rhs = '0'
    if (opItem.source === 'number') {
      rhs = String(opItem.value ?? 0)
    } else if (opItem.source === 'card') {
      rhs = opItem.card_key || 'k1'
    } else if (opItem.source === 'metric') {
      rhs = opItem.metric || '0'
    } else if (opItem.source === 'record_count') {
      if (opItem.scope === 'custom') {
        const conds = ruleListToFormulaConds(opItem.rules)
        rhs = conds.length ? `agg_count(${conds.join(', ')})` : 'all.record_count'
      } else {
        rhs = opItem.scope === 'all' ? 'all.record_count' : 'record_count'
      }
    } else if (opItem.source === 'field') {
      const f = opItem.field || ''
      const st = opItem.stat || 'sum'
      if (opItem.scope === 'custom') {
        const conds = ruleListToFormulaConds(opItem.rules)
        rhs = st === 'count' ? `agg_count(${conds.join(', ')})` : `agg_${st}(${f}${conds.length ? ', ' + conds.join(', ') : ''})`
      } else if (opItem.scope === 'all') {
        rhs = `all.${f}__${st}`
      } else {
        rhs = `${f}__${st}`
      }
    }
    expr = `(${expr}) ${opItem.op} (${rhs})`
  }
  return expr
}

function summarizeCardFormula(c: KpiCardState, numericRefs: { ref: string; label: string }[], allCards: KpiCardState[]): string {
  const fieldName = (ref: string) => numericRefs.find((r) => r.ref === ref)?.label ?? ref
  let baseLabel = ''
  if (c.kind === 'count') baseLabel = 'تعداد رکورد'
  else if (c.kind === 'metric') baseLabel = `متریک(${c.metric || '؟'})`
  else if (c.kind === 'stat') baseLabel = `${AGG_LABEL[c.stat] ?? c.stat}(${fieldName(c.field)})`
  else baseLabel = c.formula || 'فرمول'
  if (c.rules?.length || (c.search ?? '').trim()) baseLabel += ' [فیلترشده]'
  let acc = baseLabel
  const opSym: Record<string, string> = { '+': '+', '-': '−', '*': '×', '/': '÷' }
  for (const st of c.operations ?? []) {
    let rhs = ''
    if (st.source === 'number') rhs = String(st.value ?? 0)
    else if (st.source === 'card') {
      const target = allCards.find((x) => x.key === st.card_key)
      rhs = `${st.card_key}${target?.label ? ` (${target.label})` : ''}`
    } else if (st.source === 'metric') rhs = `متریک(${st.metric || '؟'})`
    else if (st.source === 'record_count') {
      rhs = st.scope === 'all' ? 'تعداد کل گزارش' : st.scope === 'custom' ? 'تعداد شرطی' : 'تعداد کارت'
    } else {
      const scopeTxt = st.scope === 'all' ? 'کل گزارش' : st.scope === 'custom' ? 'فیلتر مرحله' : 'فیلتر کارت'
      rhs = `${AGG_LABEL[st.stat ?? 'sum'] ?? st.stat}(${fieldName(st.field ?? '')} · ${scopeTxt})`
    }
    acc = `(${acc}) ${opSym[st.op] ?? st.op} ${rhs}`
  }
  return acc
}

export default function KpiWidgetEditor({
  reportId,
  draft,
  onChange,
  numericRefs,
  metricKeys,
  allFilterFields,
  formulaVars,
}: {
  reportId?: number | null
  draft: KpiWidgetDraft
  onChange: (next: KpiWidgetDraft) => void
  numericRefs: { ref: string; label: string; group?: string }[]
  metricKeys: string[]
  allFilterFields: FilterFieldOption[]
  formulaVars: { var: string; label: string; group: string }[]
}) {
  const [kpiFilterOpenIdx, setKpiFilterOpenIdx] = useState<number | null>(() => {
    const i = draft.cards.findIndex((x) => (x.rules?.length ?? 0) > 0 || (x.search ?? '').trim() !== '')
    return i >= 0 ? i : null
  })
  const [globalFilterOpen, setGlobalFilterOpen] = useState(
    () => draft.rules.length > 0 || draft.search.trim() !== '',
  )
  const [stepFilterOpenKey, setStepFilterOpenKey] = useState<string | null>(null)
  const [aggWizardCardIdx, setAggWizardCardIdx] = useState<number | null>(null)
  const [aggFunc, setAggFunc] = useState<'agg_sum' | 'agg_avg' | 'agg_min' | 'agg_max' | 'agg_count'>('agg_sum')
  const [aggField, setAggField] = useState(() => numericRefs[0]?.ref ?? '')
  const [aggConds, setAggConds] = useState<{ field: string; op: string; value: string }[]>([])
  const [varScopeTab, setVarScopeTab] = useState<'card' | 'all'>('card')
  const formulaRefs = useRef<Record<number, HTMLTextAreaElement | null>>({})

  const [previewing, setPreviewing] = useState(false)
  const [previewCards, setPreviewCards] = useState<ReportKpiCard[] | null>(null)
  const [previewCount, setPreviewCount] = useState<number | null>(null)
  const [previewError, setPreviewError] = useState<string | null>(null)
  const [copiedKpiCard, setCopiedKpiCard] = useState<CopiedKpiCardPayload | null>(() => getCopiedKpiCard())
  const [copyToast, setCopyToast] = useState<string | null>(null)

  useEffect(() => subscribeCopiedKpiCard(setCopiedKpiCard), [])

  const cards = draft.cards
  const setCards = (updater: (prev: KpiCardState[]) => KpiCardState[]) =>
    onChange({ ...draft, cards: updater(draft.cards) })

  const cloneCardWithNewKey = (
    src: Partial<KpiCardState>,
    existingCards: KpiCardState[],
    appendCopySuffix: boolean,
  ): KpiCardState => {
    const raw = cloneJson(src) as Partial<KpiCardState>
    const newKey = nextKpiCardKey(existingCards)
    const rawLabel = (raw.label ?? '').trim()
    return {
      ...emptyKpiCard(newKey),
      ...raw,
      key: newKey,
      label: rawLabel
        ? appendCopySuffix && !rawLabel.endsWith('(کپی)')
          ? `${rawLabel} (کپی)`
          : rawLabel
        : '',
      sub: [...(raw.sub ?? [])],
      rules: cloneJson(raw.rules ?? []),
      match: raw.match === 'any' ? 'any' : 'all',
      search: String(raw.search ?? ''),
      operations: cloneJson(raw.operations ?? []),
    }
  }

  const copySingleCard = (card: KpiCardState) => {
    const title = card.label || card.field || card.key
    copyKpiCardToClipboard(card, title)
    setCopyToast(`کارت «${title}» با تمام شروط و فیلترها کپی شد — اکنون می‌توانید آن را در همین ویجت یا ویجت/تب دیگر پیست کنید.`)
  }

  const duplicateSingleCard = (idx: number) => {
    const src = cards[idx]
    const cloned = cloneCardWithNewKey(src, cards, true)
    const nextList = [...cards]
    nextList.splice(idx + 1, 0, cloned)
    onChange({ ...draft, cards: nextList })
    if ((cloned.rules?.length ?? 0) > 0 || (cloned.search ?? '').trim() !== '') {
      setKpiFilterOpenIdx(idx + 1)
    }
    setCopyToast(`کارت «${cloned.label || cloned.key}» با تمام شروط و فیلترها تکثیر شد.`)
  }

  const pasteCopiedCard = () => {
    if (!copiedKpiCard) return
    const pasted = cloneCardWithNewKey(
      copiedKpiCard.card as Partial<KpiCardState>,
      cards,
      false,
    )
    const newIdx = cards.length
    onChange({ ...draft, cards: [...cards, pasted] })
    if ((pasted.rules?.length ?? 0) > 0 || (pasted.search ?? '').trim() !== '') {
      setKpiFilterOpenIdx(newIdx)
    }
    setCopyToast(`کارت «${pasted.label || pasted.key}» با تمام فیلترها و شروط پیست شد.`)
  }

  const globalFilterCount = draft.rules.length + (draft.search.trim() ? 1 : 0)

  const allScopeFormulaVars = useMemo(
    () =>
      formulaVars
        .filter((v) => (v.var.match(/\./g) ?? []).length <= 1)
        .map((v) => ({
          var: `all.${v.var}`,
          label: `کل گزارش: ${v.label}`,
          group: 'کل گزارش (بدون فیلتر کارت)',
        })),
    [formulaVars],
  )

  const runLivePreview = async () => {
    if (!reportId) {
      setPreviewError('ابتدا گزارش را ایجاد/ذخیره کنید تا امکان پیش‌نمایش روی داده‌ها فعال شود.')
      return
    }
    setPreviewing(true)
    setPreviewError(null)
    try {
      const cfg = buildKpiWidgetConfig(draft)
      const res = await previewFactoryTabWidget(reportId, 'kpi', cfg)
      setPreviewCards((res.data?.cards as ReportKpiCard[] | undefined) ?? [])
      setPreviewCount(res.record_count)
    } catch (e: unknown) {
      const msg =
        (e as { response?: { data?: { detail?: string; error?: string } } })?.response?.data?.detail ??
        (e as { response?: { data?: { detail?: string; error?: string } } })?.response?.data?.error ??
        (e instanceof Error ? e.message : 'خطا در محاسبه پیش‌نمایش')
      setPreviewError(String(msg))
      setPreviewCards(null)
    } finally {
      setPreviewing(false)
    }
  }

  const moveCard = (idx: number, dir: -1 | 1) => {
    const nxt = idx + dir
    if (nxt < 0 || nxt >= cards.length) return
    setCards((prev) => {
      const arr = [...prev]
      const [item] = arr.splice(idx, 1)
      arr.splice(nxt, 0, item)
      return arr
    })
  }

  const addOperation = (cardIdx: number, op: '+' | '-' | '*' | '/' = '*') => {
    setCards((prev) =>
      prev.map((x, i) =>
        i === cardIdx
          ? {
              ...x,
              operations: [
                ...(x.operations ?? []),
                {
                  op,
                  source: 'number',
                  value: op === '*' || op === '/' ? 100 : 0,
                  field: numericRefs[0]?.ref ?? '',
                  stat: 'sum',
                  scope: 'card',
                  rules: [],
                  match: 'all',
                  search: '',
                },
              ],
            }
          : x,
      ),
    )
  }

  const insertCardFormulaToken = (cardIdx: number, token: string) => {
    const ta = formulaRefs.current[cardIdx]
    const cur = cards[cardIdx]?.formula ?? ''
    if (!ta) {
      const sep = cur && !/[\s(+\-*/,]$/.test(cur) ? ' ' : ''
      setCards((p) => p.map((x, i) => (i === cardIdx ? { ...x, formula: `${cur}${sep}${token}` } : x)))
      return
    }
    const s = ta.selectionStart ?? cur.length
    const e = ta.selectionEnd ?? cur.length
    const before = cur.slice(0, s)
    const padLeft = before && !/[\s(+\-*/,]$/.test(before) && !/^[+\-*/),]/.test(token) ? ' ' : ''
    const next = before + padLeft + token + cur.slice(e)
    setCards((p) => p.map((x, i) => (i === cardIdx ? { ...x, formula: next } : x)))
    const cursorPos = before.length + padLeft.length + token.length
    requestAnimationFrame(() => {
      ta.focus()
      ta.setSelectionRange(cursorPos, cursorPos)
    })
  }

  const buildWizardExpr = () => {
    const target = aggField || numericRefs[0]?.ref || 'in.field'
    const condParts = aggConds
      .filter((cd) => cd.field && (cd.value ?? '').trim() !== '')
      .map((cd) => `${cd.field} ${cd.op} ${escapeStrLiteral(cd.value)}`)
    if (aggFunc === 'agg_count') {
      return `agg_count(${condParts.join(', ')})`
    }
    return `${aggFunc}(${target}${condParts.length ? ', ' + condParts.join(', ') : ''})`
  }

  return (
    <div className="mt-4 space-y-3">
      {/* نوار ابزار بالای ویجت KPI: افزودن کارت، چیدمان نمایش و پیش‌نمایش زنده */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-brand-200/70 bg-white/80 p-2.5 dark:border-slate-700 dark:bg-slate-900/70">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold text-ink-700 dark:text-slate-200">
            کارت‌های شاخص ({cards.length})
          </span>
          <button
            type="button"
            className="btn-secondary !h-7 !px-2.5 text-xs font-bold text-brand-700 dark:text-brand-300"
            onClick={() =>
              setCards((p) => [...p, { ...emptyKpiCard(nextKpiCardKey(p)), field: numericRefs[0]?.ref ?? '' }])
            }
          >
            <Plus className="h-3.5 w-3.5" /> افزودن کارت شاخص
          </button>
          {copiedKpiCard && (
            <button
              type="button"
              onClick={pasteCopiedCard}
              className="btn-secondary !h-7 !px-2.5 text-xs font-bold text-indigo-700 hover:bg-indigo-50 dark:text-indigo-300 dark:hover:bg-indigo-950/40"
              title={`پیست کارت کپی‌شده «${copiedKpiCard.source_label || 'کارت'}» همراه با تمام شروط و فیلترها`}
            >
              <ClipboardPaste className="h-3.5 w-3.5" />
              <span>پیست کارت کپی‌شده</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setGlobalFilterOpen((o) => !o)}
            className={`inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-bold transition ${
              globalFilterCount > 0 || globalFilterOpen
                ? 'border-brand-300 bg-brand-50 text-brand-700 dark:border-brand-800 dark:bg-brand-950/40 dark:text-brand-300'
                : 'border-ink-200 text-ink-600 hover:bg-ink-50 dark:border-slate-700 dark:text-slate-300'
            }`}
            title="فیلتر سراسری روی تمام کارت‌های این ویجت KPI"
          >
            <Filter className="h-3 w-3" />
            <span>فیلتر کلی ویجت</span>
            {globalFilterCount > 0 && (
              <span className="rounded-full bg-brand-600 px-1.5 text-[10px] text-white">{globalFilterCount}</span>
            )}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* انتخاب نحوه چیدمان کارت‌های KPI */}
          <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => onChange({ ...draft, display: { ...draft.display, layout_mode: 'grid' } })}
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-bold transition ${
                (draft.display.layout_mode ?? 'grid') === 'grid'
                  ? 'bg-white text-brand-700 shadow-2xs dark:bg-slate-900 dark:text-brand-300'
                  : 'text-ink-500 hover:text-ink-800 dark:text-slate-400'
              }`}
              title="نمایش کارت‌ها کنار هم (شبکه‌ای)"
            >
              <Grid2x2 className="h-3 w-3" /> کنار هم
            </button>
            <button
              type="button"
              onClick={() => onChange({ ...draft, display: { ...draft.display, layout_mode: 'stack' } })}
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-bold transition ${
                draft.display.layout_mode === 'stack'
                  ? 'bg-white text-brand-700 shadow-2xs dark:bg-slate-900 dark:text-brand-300'
                  : 'text-ink-500 hover:text-ink-800 dark:text-slate-400'
              }`}
              title="نمایش کارت‌ها زیر هم (عمودی)"
            >
              <List className="h-3 w-3" /> زیر هم
            </button>
            <button
              type="button"
              onClick={() => onChange({ ...draft, display: { ...draft.display, layout_mode: 'table' } })}
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-bold transition ${
                draft.display.layout_mode === 'table'
                  ? 'bg-white text-brand-700 shadow-2xs dark:bg-slate-900 dark:text-brand-300'
                  : 'text-ink-500 hover:text-ink-800 dark:text-slate-400'
              }`}
              title="نمایش شاخص‌ها در قالب یک جدول منظم"
            >
              <TableIcon className="h-3 w-3" /> قالب جدول
            </button>
          </div>

          {(draft.display.layout_mode ?? 'grid') === 'grid' && (
            <select
              className="input !h-7 w-28 !py-0 text-[11px]"
              value={String(draft.display.columns ?? 'auto')}
              onChange={(e) => {
                const v = e.target.value
                onChange({
                  ...draft,
                  display: {
                    ...draft.display,
                    columns: v === 'auto' ? 'auto' : (Number(v) as 1 | 2 | 3 | 4 | 6),
                  },
                })
              }}
              title="تعداد ستون کارت‌ها در هر ردیف"
            >
              <option value="auto">ستون: خودکار</option>
              <option value="1">۱ ستون</option>
              <option value="2">۲ ستون</option>
              <option value="3">۳ ستون</option>
              <option value="4">۴ ستون</option>
              <option value="6">۶ ستون</option>
            </select>
          )}

          {draft.display.layout_mode === 'table' && (
            <select
              className="input !h-7 w-36 !py-0 text-[11px]"
              value={draft.display.table_orientation ?? 'rows'}
              onChange={(e) =>
                onChange({
                  ...draft,
                  display: {
                    ...draft.display,
                    table_orientation: e.target.value as 'rows' | 'columns',
                  },
                })
              }
            >
              <option value="rows">جدول سطری (هر KPI یک ردیف)</option>
              <option value="columns">جدول ستونی (کنار هم در ۱ سطر)</option>
            </select>
          )}

          <label
            className={`inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-lg border px-2 text-[11px] font-bold transition ${
              draft.display.show_sub_stats !== false
                ? 'border-brand-300 bg-brand-50 text-brand-700 dark:border-brand-800 dark:bg-brand-950/40 dark:text-brand-300'
                : 'border-ink-200 bg-white text-ink-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400'
            }`}
            title="کنترل نمایش یا عدم نمایش آمار تکمیلی (جمع کل، میانگین، کمینه، بیشینه) زیر کارت‌ها و در جدول KPI"
          >
            <input
              type="checkbox"
              checked={draft.display.show_sub_stats !== false}
              onChange={(e) =>
                onChange({
                  ...draft,
                  display: { ...draft.display, show_sub_stats: e.target.checked },
                })
              }
            />
            <span>نمایش جمع کل و میانگین</span>
          </label>

          <button
            type="button"
            onClick={runLivePreview}
            disabled={previewing}
            className="btn-primary !h-7 !px-3 text-[11px] font-bold flex items-center gap-1"
            title="محاسبه و آزمایش لحظه‌ای تمام کارت‌ها روی رکوردهای فعلی بدون ذخیره"
          >
            {previewing ? <Loader2 className="h-3 w-3 animate-spin" /> : <Play className="h-3 w-3" />}
            <span>تست و پیش‌نمایش زنده</span>
          </button>
        </div>
      </div>

      {/* نوار کلیپ‌بورد کپی/پیست کارت شاخص + پیام راهنما */}
      {copiedKpiCard && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50/70 px-3 py-2 text-xs dark:border-indigo-900/60 dark:bg-indigo-950/30">
          <div className="flex flex-wrap items-center gap-2">
            <ClipboardPaste className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            <span className="font-bold text-indigo-900 dark:text-indigo-200">کارت آماده پیست:</span>
            <span className="rounded-md bg-white px-2 py-0.5 font-bold text-ink-800 shadow-2xs dark:bg-slate-900 dark:text-slate-100">
              {String((copiedKpiCard.card as Partial<KpiCardState>).label || copiedKpiCard.source_label || (copiedKpiCard.card as Partial<KpiCardState>).key || 'کارت شاخص')}
            </span>
            <span className="text-[11px] text-indigo-700/80 dark:text-indigo-300/80">
              ({((copiedKpiCard.card as Partial<KpiCardState>).rules?.length ?? 0)} شرط فیلتر · {((copiedKpiCard.card as Partial<KpiCardState>).operations?.length ?? 0)} مرحله عملیات)
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={pasteCopiedCard}
              className="btn-primary !h-7 !px-3 text-[11px] font-bold flex items-center gap-1"
            >
              <ClipboardPaste className="h-3 w-3" />
              <span>پیست و افزودن به کارت‌ها</span>
            </button>
            <button
              type="button"
              onClick={() => { clearCopiedKpiCard(); setCopyToast(null) }}
              className="rounded-lg p-1 text-ink-400 hover:bg-rose-50 hover:text-rose-600"
              title="پاک کردن حافظه کپی کارت"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
      {copyToast && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-1.5 text-[11px] font-semibold text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300">
          <span>{copyToast}</span>
          <button type="button" onClick={() => setCopyToast(null)} className="text-emerald-600 hover:text-emerald-900">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* فیلتر سراسری کل ویجت KPI */}
      {globalFilterOpen && (
        <div className="space-y-2 rounded-xl border border-brand-200 bg-brand-50/40 p-3 dark:border-brand-900/60 dark:bg-slate-800/60">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-[11px] font-bold text-brand-900 dark:text-brand-200">
              فیلتر سراسری ویجت (پیش از فیلتر هر کارت روی همه کارت‌ها اعمال می‌شود):
            </span>
            <select
              className="input !h-8 w-auto !py-0 text-[11px]"
              value={draft.match}
              onChange={(e) => onChange({ ...draft, match: e.target.value as 'all' | 'any' })}
            >
              <option value="all">همه شروط (AND)</option>
              <option value="any">حداقل یکی از شروط (OR)</option>
            </select>
            <input
              type="text"
              className="input !h-8 flex-1 min-w-[180px] !py-0 text-[11px]"
              placeholder="جستجوی متنی کلی در رکوردها..."
              value={draft.search}
              onChange={(e) => onChange({ ...draft, search: e.target.value })}
            />
          </div>
          <FilterRuleEditor
            compact
            fields={allFilterFields}
            rules={draft.rules}
            onChange={(nextRules) => onChange({ ...draft, rules: nextRules })}
          />
        </div>
      )}

      {/* باکس نمایش نتیجه پیش‌نمایش زنده */}
      {previewError && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{previewError}</span>
        </div>
      )}
      {previewCards && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-2.5 dark:border-emerald-900/50 dark:bg-emerald-950/20">
          <div className="mb-2 flex items-center justify-between text-[11px] font-bold text-emerald-800 dark:text-emerald-300">
            <span className="flex items-center gap-1">
              <Sparkles className="h-3.5 w-3.5" /> پیش‌نمایش زنده روی {formatNumber(previewCount ?? 0)} رکورد فعلی
            </span>
            <button
              type="button"
              className="text-ink-400 hover:text-ink-700"
              onClick={() => setPreviewCards(null)}
            >
              بستن پیش‌نمایش
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {previewCards.map((pc, pi) => (
              <div
                key={pc.key || pi}
                className={`rounded-lg border px-2.5 py-1.5 text-xs ${
                  pc.hidden
                    ? 'border-dashed border-slate-300 bg-slate-100/80 opacity-75 dark:border-slate-700 dark:bg-slate-800'
                    : 'border-emerald-200 bg-white dark:border-emerald-800/50 dark:bg-slate-900'
                }`}
              >
                <div className="flex items-center gap-1.5 text-[10px] text-ink-500 dark:text-slate-400">
                  <span className="font-mono font-bold text-brand-600">{pc.key}</span>
                  <span>{pc.label}</span>
                  {pc.hidden && <span className="rounded bg-slate-200 px-1 text-[9px] dark:bg-slate-700">مخفی</span>}
                </div>
                <div className="mt-0.5 font-extrabold text-slate-900 dark:text-white">
                  {pc.value == null || pc.value === ''
                    ? '—'
                    : typeof pc.value === 'string'
                      ? pc.value
                      : formatNumber(pc.value)}
                  {pc.unit ? <span className="mr-1 text-[10px] font-normal text-ink-500">{pc.unit}</span> : null}
                </div>
                {pc.error && <div className="text-[10px] text-rose-600">{pc.error}</div>}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* لیست کارت‌های شاخص */}
      {cards.map((c, idx) => {
        const filterCount = (c.rules?.length ?? 0) + ((c.search ?? '').trim() ? 1 : 0)
        const isFilterOpen = kpiFilterOpenIdx === idx
        const otherCards = cards.filter((_, i) => i !== idx)
        const ops = c.operations ?? []
        const liveCard = previewCards?.[idx]
        const formulaSummary = ops.length > 0 ? summarizeCardFormula(c, numericRefs, cards) : ''

        return (
          <div
            key={idx}
            className={`rounded-xl border p-2.5 shadow-2xs transition ${
              c.hidden
                ? 'border-dashed border-slate-300 bg-slate-50/70 dark:border-slate-700 dark:bg-slate-900/50'
                : 'border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900'
            }`}
          >
            {/* ردیف اصلی تنظیم کارت */}
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="flex flex-col">
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => moveCard(idx, -1)}
                  className="text-ink-400 hover:text-ink-700 disabled:opacity-25"
                  title="انتقال به بالا / چپ"
                >
                  <ChevronUp className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  disabled={idx === cards.length - 1}
                  onClick={() => moveCard(idx, 1)}
                  className="text-ink-400 hover:text-ink-700 disabled:opacity-25"
                  title="انتقال به پایین / راست"
                >
                  <ChevronDown className="h-3.5 w-3.5" />
                </button>
              </div>

              <input
                type="text"
                dir="ltr"
                className="input !h-8 w-16 !px-1 text-center font-mono text-[11px] font-bold text-brand-700 dark:text-brand-300"
                value={c.key || `k${idx + 1}`}
                title="شناسه متغیر این کارت (برای استفاده در فرمول یا عملیات سایر کارت‌ها)"
                onChange={(e) =>
                  setCards((p) =>
                    p.map((x, i) =>
                      i === idx ? { ...x, key: e.target.value.replace(/[^A-Za-z0-9_]/g, '') } : x,
                    ),
                  )
                }
              />

              <select
                className="input !h-8 w-36 !py-0 text-xs font-semibold"
                value={c.kind}
                onChange={(e) =>
                  setCards((p) => p.map((x, i) => (i === idx ? { ...x, kind: e.target.value as KpiCardState['kind'] } : x)))
                }
              >
                <option value="stat">آمار فیلد (جمع/میانگین...)</option>
                <option value="count">تعداد رکورد</option>
                <option value="metric">متریک گزارش</option>
                <option value="formula">فرمول آزاد (پیشرفته)</option>
              </select>

              {c.kind === 'stat' && (
                <>
                  <select
                    className="input !h-8 w-44 !py-0 text-xs"
                    value={c.field}
                    onChange={(e) => setCards((p) => p.map((x, i) => (i === idx ? { ...x, field: e.target.value } : x)))}
                  >
                    <option value="">انتخاب فیلد...</option>
                    {numericRefs.map((r) => (
                      <option key={r.ref} value={r.ref}>{r.label}</option>
                    ))}
                  </select>
                  <select
                    className="input !h-8 w-24 !py-0 text-xs font-bold"
                    value={c.stat}
                    onChange={(e) => setCards((p) => p.map((x, i) => (i === idx ? { ...x, stat: e.target.value } : x)))}
                  >
                    {AGGS.map((a) => (
                      <option key={a} value={a}>{AGG_LABEL[a]}</option>
                    ))}
                  </select>
                </>
              )}

              {c.kind === 'metric' && (
                <select
                  className="input !h-8 w-44 !py-0 text-xs"
                  value={c.metric}
                  onChange={(e) => setCards((p) => p.map((x, i) => (i === idx ? { ...x, metric: e.target.value } : x)))}
                >
                  <option value="">انتخاب متریک...</option>
                  {metricKeys.map((k) => (
                    <option key={k} value={k}>{k}</option>
                  ))}
                </select>
              )}

              <input
                className="input !h-8 w-36 !py-0 text-xs"
                placeholder="عنوان کارت (اختیاری)"
                value={c.label}
                onChange={(e) => setCards((p) => p.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)))}
              />

              <input
                className="input !h-8 w-16 !py-0 text-center text-xs"
                placeholder="واحد"
                value={c.unit ?? ''}
                onChange={(e) => setCards((p) => p.map((x, i) => (i === idx ? { ...x, unit: e.target.value } : x)))}
              />

              {c.kind === 'stat' && ops.length === 0 && draft.display.show_sub_stats !== false && (
                <div className="flex flex-wrap items-center gap-1">
                  {AGGS.filter((a) => a !== 'count').map((a) => (
                    <label
                      key={a}
                      className="flex cursor-pointer items-center gap-1 rounded-lg border px-1.5 py-0.5 text-[10px] text-slate-500 dark:border-slate-700 dark:text-slate-400"
                    >
                      <input
                        type="checkbox"
                        className="hidden"
                        checked={c.sub.includes(a)}
                        onChange={() =>
                          setCards((p) =>
                            p.map((x, i) =>
                              i === idx
                                ? { ...x, sub: x.sub.includes(a) ? x.sub.filter((s) => s !== a) : [...x.sub, a] }
                                : x,
                            ),
                          )
                        }
                      />
                      <span className={c.sub.includes(a) ? 'font-bold text-brand-600' : ''}>{AGG_LABEL[a]}</span>
                    </label>
                  ))}
                </div>
              )}

              <button
                type="button"
                onClick={() => setKpiFilterOpenIdx((cur) => (cur === idx ? null : idx))}
                className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2 text-[11px] font-bold transition ${
                  filterCount > 0 || isFilterOpen
                    ? 'border-brand-300 bg-brand-50 text-brand-700 dark:border-brand-800 dark:bg-brand-950/40 dark:text-brand-300'
                    : 'border-ink-200 bg-ink-50/60 text-ink-600 hover:bg-ink-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                }`}
                title="شرط‌گذاری و فیلتر رکوردها پیش از محاسبه این کارت"
              >
                <Filter className="h-3 w-3" />
                <span>فیلتر</span>
                {filterCount > 0 && (
                  <span className="rounded-full bg-brand-600 px-1.5 text-[10px] text-white">{filterCount}</span>
                )}
              </button>

              {(draft.display.layout_mode ?? 'grid') === 'grid' && !c.hidden && (
                <button
                  type="button"
                  onClick={() =>
                    setCards((p) => p.map((x, i) => (i === idx ? { ...x, col_span: x.col_span === 2 ? 1 : 2 } : x)))
                  }
                  className={`h-8 rounded-lg border px-2 text-[10px] font-bold transition ${
                    c.col_span === 2
                      ? 'border-brand-300 bg-brand-50 text-brand-700 dark:border-brand-800 dark:bg-brand-950/40'
                      : 'border-ink-200 text-ink-500 hover:bg-ink-50 dark:border-slate-700'
                  }`}
                  title="پهنای کارت در چیدمان شبکه‌ای (۱ یا ۲ ستون)"
                >
                  {c.col_span === 2 ? 'عرض ۲ ستون' : 'عرض ۱'}
                </button>
              )}

              <button
                type="button"
                onClick={() => setCards((p) => p.map((x, i) => (i === idx ? { ...x, hidden: !x.hidden } : x)))}
                className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2 text-[10px] font-bold transition ${
                  c.hidden
                    ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200'
                    : 'border-ink-200 text-ink-500 hover:bg-ink-50 dark:border-slate-700 dark:text-slate-400'
                }`}
                title="اگر مخفی باشد در گزارش نهایی نمایش داده نمی‌شود ولی کارت‌های دیگر می‌توانند از مقدار آن استفاده کنند"
              >
                {c.hidden ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                <span>{c.hidden ? 'کمکی (مخفی)' : 'نمایش'}</span>
              </button>

              {liveCard && (
                <span className="rounded-lg bg-emerald-50 px-2 py-1 text-[11px] font-extrabold text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                  {liveCard.value == null || liveCard.value === ''
                    ? '—'
                    : typeof liveCard.value === 'string'
                      ? liveCard.value
                      : formatNumber(liveCard.value)}
                  {liveCard.unit ? ` ${liveCard.unit}` : ''}
                </span>
              )}

              <div className="mr-auto flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => copySingleCard(c)}
                  className="inline-flex h-7 items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50/60 px-2 text-[10px] font-bold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-900/60 dark:bg-indigo-950/40 dark:text-indigo-300"
                  title="کپی کامل این کارت همراه با تمام فیلترها، شروط، عملیات و فرمول برای پیست در همین ویجت یا هر ویجت/تب دیگر"
                >
                  <Copy className="h-3 w-3" />
                  <span>کپی</span>
                </button>
                <button
                  type="button"
                  onClick={() => duplicateSingleCard(idx)}
                  className="rounded-lg p-1.5 text-ink-400 hover:bg-brand-50 hover:text-brand-600 dark:hover:bg-slate-800"
                  title="تکثیر فوری کارت همراه با تمام شروط در همینجا"
                >
                  <CopyPlus className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  className="rounded-lg p-1.5 text-ink-400 hover:bg-rose-50 hover:text-rose-600"
                  onClick={() => setCards((p) => p.filter((_, i) => i !== idx))}
                  title="حذف کارت"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* زنجیره عملیات ریاضی مرحله‌ای (ضرب، تقسیم، جمع، تفریق) */}
            {c.kind !== 'formula' && (
              <div className="mt-2.5 space-y-2 rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5 dark:border-slate-700 dark:bg-slate-800/40">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-ink-700 dark:text-slate-200">
                    محاسبات زنجیره‌ای روی نتیجه این کارت (× ضرب، ÷ تقسیم، + جمع، − تفریق):
                  </span>
                  <div className="flex flex-wrap items-center gap-1">
                    {(['*', '/', '+', '-'] as const).map((sym) => (
                      <button
                        key={sym}
                        type="button"
                        onClick={() => addOperation(idx, sym)}
                        className="h-6 rounded-md border border-brand-200 bg-white px-2 text-[11px] font-bold text-brand-700 hover:bg-brand-50 dark:border-slate-600 dark:bg-slate-900 dark:text-brand-300"
                      >
                        {sym === '*' ? '× ضرب‌در...' : sym === '/' ? '÷ تقسیم‌بر...' : sym === '+' ? '+ جمع با...' : '− منهای...'}
                      </button>
                    ))}
                  </div>
                </div>

                {ops.map((st, sIdx) => {
                  const sKey = `${idx}:${sIdx}`
                  const isStepFilterOpen = stepFilterOpenKey === sKey
                  const stepFilterCount = (st.rules?.length ?? 0) + ((st.search ?? '').trim() ? 1 : 0)
                  const updateStep = (patch: Partial<KpiOperationStep>) =>
                    setCards((p) =>
                      p.map((x, i) =>
                        i === idx
                          ? {
                              ...x,
                              operations: (x.operations ?? []).map((item, j) =>
                                j === sIdx ? { ...item, ...patch } : item,
                              ),
                            }
                          : x,
                      ),
                    )
                  return (
                    <div key={sIdx} className="space-y-1.5 rounded-lg border border-slate-200 bg-white p-2 dark:border-slate-700 dark:bg-slate-900">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-ink-500 dark:bg-slate-800">
                          مرحله {sIdx + 1}
                        </span>
                        <select
                          className="input !h-7 w-28 !py-0 text-xs font-bold text-brand-700 dark:text-brand-300"
                          value={st.op}
                          onChange={(e) => updateStep({ op: e.target.value as KpiOperationStep['op'] })}
                        >
                          <option value="*">× ضرب در</option>
                          <option value="/">÷ تقسیم بر</option>
                          <option value="+">+ به علاوه</option>
                          <option value="-">− منهای</option>
                        </select>

                        <select
                          className="input !h-7 w-32 !py-0 text-xs"
                          value={st.source}
                          onChange={(e) => updateStep({ source: e.target.value as KpiOperationStep['source'] })}
                        >
                          <option value="number">عدد ثابت</option>
                          <option value="field">فیلد دیگر</option>
                          <option value="card">کارت KPI دیگر</option>
                          <option value="metric">متریک گزارش</option>
                          <option value="record_count">تعداد رکوردها</option>
                        </select>

                        {st.source === 'number' && (
                          <input
                            type="number"
                            step="any"
                            dir="ltr"
                            className="input !h-7 w-28 !py-0 text-xs font-mono"
                            value={st.value ?? 0}
                            onChange={(e) => updateStep({ value: e.target.value })}
                          />
                        )}

                        {st.source === 'card' && (
                          <select
                            className="input !h-7 min-w-[160px] flex-1 !py-0 text-xs"
                            value={st.card_key ?? ''}
                            onChange={(e) => updateStep({ card_key: e.target.value })}
                          >
                            <option value="">انتخاب کارت KPI...</option>
                            {otherCards.map((oc) => (
                              <option key={oc.key} value={oc.key}>
                                {oc.key}: {oc.label || oc.field || 'کارت'}
                              </option>
                            ))}
                          </select>
                        )}

                        {st.source === 'field' && (
                          <>
                            <select
                              className="input !h-7 w-40 !py-0 text-xs"
                              value={st.field ?? ''}
                              onChange={(e) => updateStep({ field: e.target.value })}
                            >
                              <option value="">انتخاب فیلد...</option>
                              {numericRefs.map((r) => (
                                <option key={r.ref} value={r.ref}>{r.label}</option>
                              ))}
                            </select>
                            <select
                              className="input !h-7 w-24 !py-0 text-xs"
                              value={st.stat ?? 'sum'}
                              onChange={(e) => updateStep({ stat: e.target.value })}
                            >
                              {AGGS.map((a) => (
                                <option key={a} value={a}>{AGG_LABEL[a]}</option>
                              ))}
                            </select>
                          </>
                        )}

                        {st.source === 'metric' && (
                          <select
                            className="input !h-7 w-40 !py-0 text-xs"
                            value={st.metric ?? ''}
                            onChange={(e) => updateStep({ metric: e.target.value })}
                          >
                            <option value="">انتخاب متریک...</option>
                            {metricKeys.map((k) => (
                              <option key={k} value={k}>{k}</option>
                            ))}
                          </select>
                        )}

                        {(st.source === 'field' || st.source === 'metric' || st.source === 'record_count') && (
                          <>
                            <select
                              className="input !h-7 w-44 !py-0 text-[11px]"
                              value={st.scope ?? 'card'}
                              onChange={(e) => {
                                const nextScope = e.target.value as 'card' | 'all' | 'custom'
                                updateStep({ scope: nextScope })
                                if (nextScope === 'custom') setStepFilterOpenKey(sKey)
                              }}
                              title="محدوده ردیف‌ها برای محاسبه این مرحله"
                            >
                              <option value="card">روی ردیف‌های فیلتر همین کارت</option>
                              <option value="all">روی کل ردیف‌های گزارش</option>
                              <option value="custom">با فیلتر شرطی مستقل</option>
                            </select>
                            {(st.scope ?? 'card') === 'custom' && (
                              <button
                                type="button"
                                onClick={() => setStepFilterOpenKey(isStepFilterOpen ? null : sKey)}
                                className="inline-flex h-7 items-center gap-1 rounded-lg border border-brand-300 bg-brand-50 px-2 text-[10px] font-bold text-brand-700 dark:border-brand-800 dark:bg-brand-950/40 dark:text-brand-300"
                              >
                                <Filter className="h-3 w-3" />
                                شروط ({stepFilterCount})
                              </button>
                            )}
                          </>
                        )}

                        <button
                          type="button"
                          onClick={() =>
                            setCards((p) =>
                              p.map((x, i) =>
                                i === idx
                                  ? { ...x, operations: (x.operations ?? []).filter((_, j) => j !== sIdx) }
                                  : x,
                              ),
                            )
                          }
                          className="mr-auto rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          title="حذف این مرحله"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      {st.scope === 'custom' && isStepFilterOpen && (
                        <div className="space-y-1.5 rounded-lg border border-brand-200/70 bg-brand-50/30 p-2 dark:border-slate-700 dark:bg-slate-800/50">
                          <div className="flex flex-wrap items-center gap-2 text-[11px]">
                            <span className="font-bold text-ink-600 dark:text-slate-300">شروط این مرحله:</span>
                            <select
                              className="input !h-7 w-auto !py-0 text-[11px]"
                              value={st.match ?? 'all'}
                              onChange={(e) => updateStep({ match: e.target.value as 'all' | 'any' })}
                            >
                              <option value="all">همه شروط (AND)</option>
                              <option value="any">حداقل یک شرط (OR)</option>
                            </select>
                            <input
                              type="text"
                              className="input !h-7 flex-1 min-w-[140px] !py-0 text-[11px]"
                              placeholder="جستجوی متنی..."
                              value={st.search ?? ''}
                              onChange={(e) => updateStep({ search: e.target.value })}
                            />
                          </div>
                          <FilterRuleEditor
                            compact
                            fields={allFilterFields}
                            rules={st.rules ?? []}
                            onChange={(nextRules) => updateStep({ rules: nextRules })}
                          />
                        </div>
                      )}
                    </div>
                  )
                })}

                {ops.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px]">
                    <span className="text-ink-600 dark:text-slate-300">
                      <span className="font-bold">خلاصه محاسبه: </span>
                      {formulaSummary}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const expr = cardToFormulaExpr(c, numericRefs)
                        setCards((p) =>
                          p.map((x, i) =>
                            i === idx ? { ...x, kind: 'formula', formula: expr, operations: [] } : x,
                          ),
                        )
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1 text-[10px] font-bold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-900 dark:bg-indigo-950/40 dark:text-indigo-300"
                      title="تبدیل این مراحل به فرمول متنی برای ویرایش آزاد با پرانتز و توابع"
                    >
                      <Wand2 className="h-3 w-3" /> تبدیل به فرمول آزاد
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* ویرایشگر فرمول آزاد (پیشرفته) + سازنده تجمیع شرطی */}
            {c.kind === 'formula' && (
              <div className="mt-2.5 space-y-2 rounded-xl border border-indigo-200/80 bg-indigo-50/40 p-3 dark:border-indigo-900/50 dark:bg-slate-800/60">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-indigo-900 dark:text-indigo-200">
                    فرمول محاسباتی آزاد (ترکیب فیلدها، کل گزارش، توابع شرطی agg و سایر کارت‌ها):
                  </span>
                  <div className="flex flex-wrap items-center gap-1">
                    {['+', '-', '*', '/', '(', ')', 'round(', 'if('].map((op) => (
                      <button
                        key={op}
                        type="button"
                        onClick={() => insertCardFormulaToken(idx, op)}
                        className="h-6 min-w-[26px] rounded-md border border-indigo-200 bg-white px-1.5 font-mono text-xs font-bold text-indigo-700 hover:bg-indigo-100 dark:border-slate-700 dark:bg-slate-900 dark:text-indigo-300"
                      >
                        {op}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setAggWizardCardIdx((cur) => (cur === idx ? null : idx))}
                      className={`inline-flex h-6 items-center gap-1 rounded-md border px-2 text-[11px] font-bold ${
                        aggWizardCardIdx === idx
                          ? 'border-indigo-500 bg-indigo-600 text-white'
                          : 'border-indigo-300 bg-white text-indigo-700 hover:bg-indigo-100 dark:border-slate-600 dark:bg-slate-900 dark:text-indigo-300'
                      }`}
                    >
                      <Wand2 className="h-3 w-3" /> سازنده عبارت شرطی (agg)
                    </button>
                  </div>
                </div>

                <textarea
                  ref={(el) => { formulaRefs.current[idx] = el }}
                  dir="ltr"
                  className="input min-h-[58px] font-mono text-xs"
                  placeholder='مثلاً: agg_sum(in.stop_hours, in.device == "هیدروکن") / all.in.stop_hours__sum * 100  یا  k1 / k2 * 100'
                  value={c.formula ?? ''}
                  onChange={(e) =>
                    setCards((p) => p.map((x, i) => (i === idx ? { ...x, formula: e.target.value } : x)))
                  }
                />

                {/* ویزارد سازنده تجمیع شرطی شبیه SqlLookup */}
                {aggWizardCardIdx === idx && (
                  <div className="space-y-2 rounded-lg border border-indigo-300 bg-white p-2.5 dark:border-indigo-800 dark:bg-slate-900">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="text-[11px] font-bold text-indigo-900 dark:text-indigo-200">ساخت عبارت تجمیع با شرط:</span>
                      <select
                        className="input !h-7 w-32 !py-0 text-xs"
                        value={aggFunc}
                        onChange={(e) => setAggFunc(e.target.value as typeof aggFunc)}
                      >
                        <option value="agg_sum">جمع (SUM)</option>
                        <option value="agg_avg">میانگین (AVG)</option>
                        <option value="agg_min">کمینه (MIN)</option>
                        <option value="agg_max">بیشینه (MAX)</option>
                        <option value="agg_count">تعداد (COUNT)</option>
                      </select>
                      {aggFunc !== 'agg_count' && (
                        <select
                          className="input !h-7 w-44 !py-0 text-xs"
                          value={aggField}
                          onChange={(e) => setAggField(e.target.value)}
                        >
                          {numericRefs.map((r) => (
                            <option key={r.ref} value={r.ref}>{r.label}</option>
                          ))}
                        </select>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          setAggConds((p) => [
                            ...p,
                            { field: allFilterFields.find((f) => f.key !== 'meta.note')?.key ?? 'in.device', op: '==', value: '' },
                          ])
                        }
                        className="btn-ghost !h-7 !px-2 text-[11px] font-bold text-indigo-700"
                      >
                        <Plus className="h-3 w-3" /> افزودن شرط
                      </button>
                    </div>
                    {aggConds.map((cd, ci) => {
                      const fMeta = allFilterFields.find((f) => f.key === cd.field)
                      return (
                        <div key={ci} className="flex flex-wrap items-center gap-1.5 text-xs">
                          <select
                            className="input !h-7 w-40 !py-0 text-xs"
                            value={cd.field}
                            onChange={(e) =>
                              setAggConds((p) => p.map((x, j) => (j === ci ? { ...x, field: e.target.value } : x)))
                            }
                          >
                            {allFilterFields.map((f) => (
                              <option key={f.key} value={f.key}>{f.label}</option>
                            ))}
                          </select>
                          <select
                            className="input !h-7 w-24 !py-0 text-xs"
                            value={cd.op}
                            onChange={(e) =>
                              setAggConds((p) => p.map((x, j) => (j === ci ? { ...x, op: e.target.value } : x)))
                            }
                          >
                            <option value="==">مساوی (=)</option>
                            <option value="!=">مخالف (≠)</option>
                            <option value=">">بزرگتر (&gt;)</option>
                            <option value=">=">≥</option>
                            <option value="<">کوچکتر (&lt;)</option>
                            <option value="<=">≤</option>
                          </select>
                          {fMeta?.options?.length ? (
                            <select
                              className="input !h-7 min-w-[140px] flex-1 !py-0 text-xs"
                              value={cd.value}
                              onChange={(e) =>
                                setAggConds((p) => p.map((x, j) => (j === ci ? { ...x, value: e.target.value } : x)))
                              }
                            >
                              <option value="">انتخاب مقدار...</option>
                              {fMeta.options.map((o) => (
                                <option key={o} value={o}>{o}</option>
                              ))}
                            </select>
                          ) : (
                            <input
                              className="input !h-7 min-w-[130px] flex-1 !py-0 text-xs"
                              placeholder="مقدار..."
                              value={cd.value}
                              onChange={(e) =>
                                setAggConds((p) => p.map((x, j) => (j === ci ? { ...x, value: e.target.value } : x)))
                              }
                            />
                          )}
                          <button
                            type="button"
                            onClick={() => setAggConds((p) => p.filter((_, j) => j !== ci))}
                            className="p-1 text-slate-400 hover:text-rose-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )
                    })}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <code dir="ltr" className="rounded bg-slate-100 px-2 py-0.5 text-[11px] text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        {buildWizardExpr()}
                      </code>
                      <button
                        type="button"
                        onClick={() => insertCardFormulaToken(idx, buildWizardExpr())}
                        className="btn-primary !h-7 !px-3 text-[11px] font-bold"
                      >
                        درج در فرمول
                      </button>
                    </div>
                  </div>
                )}

                {otherCards.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="text-[10px] font-bold text-ink-500 dark:text-slate-400">سایر کارت‌های KPI (درج با کلیک):</span>
                    {otherCards.map((oc) => (
                      <button
                        key={oc.key}
                        type="button"
                        className="chip !border !border-brand-300/70 !bg-brand-50/80 !text-[11px] font-bold text-brand-800 hover:!bg-brand-100 dark:!bg-brand-950/40 dark:!text-brand-200"
                        onClick={() => insertCardFormulaToken(idx, oc.key)}
                        title={oc.key}
                      >
                        {oc.key}: {oc.label || oc.field || 'کارت'}
                      </button>
                    ))}
                  </div>
                )}

                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-[10px]">
                    <span className="font-bold text-ink-500 dark:text-slate-400">درج متغیر از:</span>
                    <button
                      type="button"
                      onClick={() => setVarScopeTab('card')}
                      className={`rounded px-1.5 py-0.5 font-bold ${varScopeTab === 'card' ? 'bg-indigo-600 text-white' : 'bg-white text-ink-600 dark:bg-slate-900 dark:text-slate-300'}`}
                    >
                      ردیف‌های همین کارت
                    </button>
                    <button
                      type="button"
                      onClick={() => setVarScopeTab('all')}
                      className={`rounded px-1.5 py-0.5 font-bold ${varScopeTab === 'all' ? 'bg-indigo-600 text-white' : 'bg-white text-ink-600 dark:bg-slate-900 dark:text-slate-300'}`}
                    >
                      کل گزارش (بدون فیلتر کارت)
                    </button>
                  </div>
                  <div className="flex max-h-24 flex-wrap items-center gap-1 overflow-y-auto pt-0.5">
                    {(varScopeTab === 'card' ? formulaVars : allScopeFormulaVars).map((v) => (
                      <button
                        key={v.var}
                        type="button"
                        className="chip !text-[10px]"
                        title={v.var}
                        onClick={() => insertCardFormulaToken(idx, v.var)}
                      >
                        {v.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* سیاست رفتار هنگام خطا یا تقسیم بر صفر (برای فرمول یا عملیات زنجیره‌ای) */}
            {(c.kind === 'formula' || ops.length > 0) && (
              <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-slate-200/70 bg-slate-50/60 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800/40">
                <span className="text-[11px] font-semibold text-ink-600 dark:text-slate-300">
                  هنگام خطا / تقسیم بر صفر:
                </span>
                <select
                  className="input !h-7 w-auto !py-0 text-[11px]"
                  value={c.on_error ?? 'empty'}
                  onChange={(e) =>
                    setCards((p) =>
                      p.map((x, i) => (i === idx ? { ...x, on_error: e.target.value as KpiCardState['on_error'] } : x)),
                    )
                  }
                >
                  <option value="empty">خالی بماند (—)</option>
                  <option value="zero">عدد صفر (۰) ثبت شود</option>
                  <option value="error">متن خطا نمایش داده شود</option>
                  <option value="custom">مقدار دلخواه جایگزین</option>
                </select>
                {c.on_error === 'custom' && (
                  <input
                    type="text"
                    className="input !h-7 w-40 !py-0 text-[11px]"
                    placeholder="مثلاً 0 یا نامشخص"
                    value={c.error_value ?? ''}
                    onChange={(e) =>
                      setCards((p) => p.map((x, i) => (i === idx ? { ...x, error_value: e.target.value } : x)))
                    }
                  />
                )}
                {c.on_error === 'error' && (
                  <input
                    type="text"
                    className="input !h-7 flex-1 min-w-[160px] !py-0 text-[11px]"
                    placeholder="پیام خطای دلخواه (اختیاری)"
                    value={c.error_message ?? ''}
                    onChange={(e) =>
                      setCards((p) => p.map((x, i) => (i === idx ? { ...x, error_message: e.target.value } : x)))
                    }
                  />
                )}
              </div>
            )}

            {/* پنل فیلتر شرطی کارت */}
            {isFilterOpen && (
              <div className="mt-2.5 space-y-2 rounded-xl border border-brand-200/70 bg-brand-50/30 p-3 dark:border-slate-700 dark:bg-slate-800/50">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-[11px] font-bold text-ink-700 dark:text-slate-200">
                    فیلتر ردیف‌ها پیش از محاسبه این KPI:
                  </span>
                  <select
                    className="input !h-8 w-auto !py-0 text-[11px]"
                    value={c.match ?? 'all'}
                    onChange={(e) =>
                      setCards((p) => p.map((x, i) => (i === idx ? { ...x, match: e.target.value as 'all' | 'any' } : x)))
                    }
                  >
                    <option value="all">همه شروط برقرار باشند (AND)</option>
                    <option value="any">حداقل یکی از شروط برقرار باشد (OR)</option>
                  </select>
                  <input
                    type="text"
                    className="input !h-8 flex-1 min-w-[180px] !py-0 text-[11px]"
                    placeholder="جستجوی متنی سریع در ردیف‌ها (اختیاری)..."
                    value={c.search ?? ''}
                    onChange={(e) => setCards((p) => p.map((x, i) => (i === idx ? { ...x, search: e.target.value } : x)))}
                  />
                </div>
                <FilterRuleEditor
                  fields={allFilterFields}
                  rules={c.rules ?? []}
                  onChange={(nextRules) => setCards((p) => p.map((x, i) => (i === idx ? { ...x, rules: nextRules } : x)))}
                />
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
