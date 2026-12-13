import type { ComponentType, LazyExoticComponent } from 'react'
import type { FactoryTabBrief } from '../types'

export interface TabModuleProps {
  tab: FactoryTabBrief
}

export interface TabModuleDefinition {
  key: string
  label: string
  badgeLabel: string
  badgeClassName: string
  description: string
  Component: LazyExoticComponent<ComponentType<TabModuleProps>>
}
