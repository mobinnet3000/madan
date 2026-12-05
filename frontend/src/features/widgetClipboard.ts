import type { FactoryTabBrief, FactoryTabWidget, FactoryTabWidgetType, WidgetLayoutConfig } from '../types'

export interface CopiedWidgetPayload {
  widget_type: FactoryTabWidgetType
  title: string
  is_active: boolean
  config: Record<string, unknown>
  source_report_id?: number
  source_tab_id?: number | null
  source_tab_key?: string
  source_tab_name?: string
  copied_at: string
}

export interface CopiedKpiCardPayload {
  card: Record<string, unknown>
  source_label?: string
  copied_at: string
}

export function cloneJson<T>(val: T): T {
  return JSON.parse(JSON.stringify(val)) as T
}

function createLocalClipboard<T>(storageKey: string, eventName: string, isValid: (v: unknown) => v is T) {
  const get = (): T | null => {
    try {
      const raw = localStorage.getItem(storageKey)
      if (!raw) return null
      const parsed: unknown = JSON.parse(raw)
      return isValid(parsed) ? parsed : null
    } catch {
      return null
    }
  }

  const set = (payload: T): T => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(payload))
      window.dispatchEvent(new Event(eventName))
    } catch {
      // خطای فضای ذخیره‌سازی مرورگر نباید عملیات را متوقف کند
    }
    try {
      void navigator.clipboard?.writeText(JSON.stringify(payload, null, 2)).catch(() => undefined)
    } catch {
      // اختیاری
    }
    return payload
  }

  const clear = (): void => {
    try {
      localStorage.removeItem(storageKey)
      window.dispatchEvent(new Event(eventName))
    } catch {
      // نادیده گرفتن
    }
  }

  const subscribe = (onChange: (item: T | null) => void): (() => void) => {
    const notifyCurrent = () => onChange(get())
    const onStorage = (e: StorageEvent) => {
      if (e.key === storageKey) notifyCurrent()
    }
    window.addEventListener(eventName, notifyCurrent)
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener(eventName, notifyCurrent)
      window.removeEventListener('storage', onStorage)
    }
  }

  return { get, set, clear, subscribe }
}

const widgetClipboard = createLocalClipboard<CopiedWidgetPayload>(
  'madanco_widget_clipboard_v1',
  'madanco:widget-clipboard',
  (v): v is CopiedWidgetPayload =>
    Boolean(v && typeof v === 'object' && 'widget_type' in v && 'config' in v && typeof (v as CopiedWidgetPayload).config === 'object'),
)

const kpiCardClipboard = createLocalClipboard<CopiedKpiCardPayload>(
  'madanco_kpi_card_clipboard_v1',
  'madanco:kpi-card-clipboard',
  (v): v is CopiedKpiCardPayload =>
    Boolean(v && typeof v === 'object' && 'card' in v && typeof (v as CopiedKpiCardPayload).card === 'object'),
)

export const getCopiedWidget = widgetClipboard.get
export const clearCopiedWidget = widgetClipboard.clear
export const subscribeCopiedWidget = widgetClipboard.subscribe

export function copyWidgetToClipboard(
  widget: Pick<FactoryTabWidget, 'widget_type' | 'title' | 'is_active' | 'config'>,
  meta?: { reportId?: number; tab?: FactoryTabBrief | null },
): CopiedWidgetPayload {
  return widgetClipboard.set({
    widget_type: widget.widget_type,
    title: widget.title,
    is_active: widget.is_active !== false,
    config: cloneJson(widget.config ?? {}),
    source_report_id: meta?.reportId,
    source_tab_id: meta?.tab?.id ?? null,
    source_tab_key: meta?.tab?.key,
    source_tab_name: meta?.tab?.name,
    copied_at: new Date().toISOString(),
  })
}

export const getCopiedKpiCard = kpiCardClipboard.get
export const clearCopiedKpiCard = kpiCardClipboard.clear
export const subscribeCopiedKpiCard = kpiCardClipboard.subscribe

export function copyKpiCardToClipboard<T extends object>(
  card: T,
  sourceLabel?: string,
): CopiedKpiCardPayload {
  return kpiCardClipboard.set({
    card: cloneJson(card) as Record<string, unknown>,
    source_label: sourceLabel,
    copied_at: new Date().toISOString(),
  })
}

function makeUniqueTitle(baseTitle: string, existingTitles: string[], forceCopySuffix: boolean): string {
  const cleanBase = (baseTitle || 'ویجت').trim()
  const existing = new Set(existingTitles.map((t) => t.trim()))
  if (!forceCopySuffix && !existing.has(cleanBase)) {
    return cleanBase.slice(0, 100)
  }
  let candidate = `${cleanBase.slice(0, 93)} (کپی)`
  let n = 2
  while (existing.has(candidate)) {
    const suffix = ` (کپی ${n})`
    candidate = `${cleanBase.slice(0, 100 - suffix.length)}${suffix}`
    n += 1
  }
  return candidate
}

export function prepareWidgetClonePayload(
  source: Pick<CopiedWidgetPayload, 'widget_type' | 'title' | 'is_active' | 'config' | 'source_report_id'>,
  opts: { targetReportId?: number; existingTitles?: string[]; existingWidgetIds?: number[] },
): {
  widget_type: FactoryTabWidgetType
  title: string
  is_active: boolean
  config: Record<string, unknown>
} {
  const config = cloneJson(source.config ?? {})
  const sameReport = Boolean(
    opts.targetReportId && source.source_report_id && opts.targetReportId === source.source_report_id,
  )

  const layout = config.layout as WidgetLayoutConfig | undefined
  if (layout && typeof layout === 'object') {
    if (!sameReport || (layout.parent_id && opts.existingWidgetIds && !opts.existingWidgetIds.includes(layout.parent_id))) {
      delete layout.parent_id
    }
    if (Object.keys(layout).length === 0) {
      delete config.layout
    }
  }

  return {
    widget_type: source.widget_type,
    title: makeUniqueTitle(source.title, opts.existingTitles ?? [], sameReport),
    is_active: source.is_active !== false,
    config,
  }
}
