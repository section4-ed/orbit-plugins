import { isRecord } from '../data/parse'
import type { Filters } from './ProjectPicker'
import type { FoldState } from './search'

export type Preferences = {
  pins: string[]
  includeActive: boolean
  all: boolean
  filters: Filters
  folds: Record<string, FoldState>
}

export function defaults(pins: string[], all = false): Preferences {
  return { pins, all, includeActive: true, filters: { mine: false, working: false }, folds: {} }
}

export function decodePreferences(raw: unknown, seed: Preferences): Preferences {
  if (!isRecord(raw)) return seed
  const pins = Array.isArray(raw.pins) ? raw.pins.filter((id): id is string => typeof id === 'string' && !!id) : []
  const filters = isRecord(raw.filters) ? raw.filters : {}
  const folds: Record<string, FoldState> = Object.create(null)
  if (isRecord(raw.folds)) {
    for (const [id, values] of Object.entries(raw.folds)) {
      if (isRecord(values)) {
        const valid = Object.entries(values).filter((pair): pair is [string, boolean] => typeof pair[1] === 'boolean')
        folds[id] = Object.fromEntries(valid)
      }
    }
  }
  return {
    pins: [...new Set(pins)],
    includeActive: raw.includeActive !== false,
    all: raw.all === true,
    folds,
    filters: { mine: filters.mine === true, working: filters.working === true },
  }
}
