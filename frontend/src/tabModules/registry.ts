/**
 * رجیستری مرکزی ماژول‌های تب بچه در فرانت‌اند (Modular Child-Tab Registry).
 *
 * هر نوع تب یک ماژول مستقل با React.lazy (Code-Splitting واقعی) است تا هسته تب‌ها
 * سبک بماند و افزودن نوع تب‌های جدید در آینده هیچ سنگینی به سایر تب‌ها اضافه نکند.
 */

import { lazy } from 'react'
import type { TabModuleDefinition } from './types'

const SimpleTabPage = lazy(() => import('./simple/SimpleTabPage'))
const DowntimeTabPage = lazy(() => import('./downtime/DowntimeTabPage'))
const ExplorationDrillingTabPage = lazy(
  () => import('./explorationDrilling/ExplorationDrillingTabPage'),
)
const MiningFleetTabPage = lazy(
  () => import('./miningFleet/MiningFleetTabPage'),
)
const BlastOptimizationTabPage = lazy(
  () => import('./blastOptimization/BlastOptimizationTabPage'),
)

const registry = new Map<string, TabModuleDefinition>()

export function registerTabModule(def: TabModuleDefinition): void {
  registry.set(def.key, def)
}

// ── ثبت ماژول‌های پیش‌فرض ──
registerTabModule({
  key: 'simple',
  label: 'تب ساده',
  badgeLabel: 'ساده',
  badgeClassName:
    'bg-slate-100 text-slate-700 ring-1 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700',
  description: 'فرم ورودی داینامیک، خروجی‌های فرمولی، رکوردهای روزانه/بازه‌ای و گزارش‌ساز',
  Component: SimpleTabPage,
})

registerTabModule({
  key: 'downtime',
  label: 'تب توقفاتی',
  badgeLabel: 'توقفاتی',
  badgeClassName:
    'bg-rose-50 text-rose-700 ring-1 ring-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:ring-rose-900/60',
  description: 'ثبت و پایش توقفات خطوط و تجهیزات، شیفت‌ها، علل خرابی و گزارش‌ساز تحلیلی',
  Component: DowntimeTabPage,
})

registerTabModule({
  key: 'exploration_drilling',
  label: 'مدیریت حفاری اکتشافی',
  badgeLabel: 'حفاری اکتشافی',
  badgeClassName:
    'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-900/60',
  description:
    'مدیریت پروژه‌ها و گمانه‌ها، گزارش روزانه حفاری، تحلیل توقفات و تجهیزات، مغزه‌گیری و RQD، هزینه‌ها و داشبورد اکتشاف',
  Component: ExplorationDrillingTabPage,
})

registerTabModule({
  key: 'fleet_haulage',
  label: 'چرخه بارگیری و حمل و مدیریت ناوگان',
  badgeLabel: 'ناوگان و حمل',
  badgeClassName:
    'bg-orange-50 text-orange-700 ring-1 ring-orange-200 dark:bg-orange-950/40 dark:text-orange-300 dark:ring-orange-900/60',
  description:
    'مدیریت ناوگان معدنی، عملکرد روزانه تجهیزات، تحلیل ۶ مرحله‌ای چرخه حمل، هماهنگی بارگیری-حمل، توقفات، جابه‌جایی مواد و هزینه‌ها',
  Component: MiningFleetTabPage,
})

registerTabModule({
  key: 'blast_optimization',
  label: 'بهینه‌سازی انفجار و آنالیز خردایش (AI)',
  badgeLabel: 'بهینه‌سازی انفجار',
  badgeClassName:
    'bg-amber-50 text-amber-800 ring-1 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-900/60',
  description:
    'آنالیز هوشمند تصاویر توده سنگ انفجار، کالیبراسیون شیء مرجع، محاسبه D20/D50/D80/D90/Dmax، ارزیابی خوراک سنگ‌شکن و گزارش مهندسی',
  Component: BlastOptimizationTabPage,
})

export function getTabModule(tabType?: string | null): TabModuleDefinition {
  if (tabType && registry.has(tabType)) {
    return registry.get(tabType)!
  }
  return registry.get('simple')!
}

export function listRegisteredTabModules(): TabModuleDefinition[] {
  return Array.from(registry.values())
}

export function getTabTypeBadge(tabType?: string | null): { label: string; className: string } {
  const mod = registry.get(tabType || 'simple')
  if (mod) {
    return { label: mod.badgeLabel, className: mod.badgeClassName }
  }
  return {
    label: tabType || 'ساده',
    className:
      'bg-amber-50 text-amber-800 ring-1 ring-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:ring-amber-900/60',
  }
}

export type { TabModuleDefinition, TabModuleProps } from './types'
