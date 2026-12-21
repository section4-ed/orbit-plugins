import { DEFAULT_GOAL, type DayLedger } from './score'
import { DEFAULT_VOLUME } from './sound'

/**
 * What Mission Control keeps between visits, in Orbit's saved preferences for the plugin: the sound setting, the daily
 * goal, the best day's points, and today's ledger. Saved data comes back through the host, so it is parsed as untrusted
 * and anything that does not fit falls back to its default.
 */
export interface Preferences {
  v: 1
  sound: { on: boolean; volume: number }
  goal: number
  best: number
  ledger: DayLedger | null
}

export const DEFAULT_PREFERENCES: Preferences = { v: 1, sound: { on: false, volume: DEFAULT_VOLUME }, goal: DEFAULT_GOAL, best: 0, ledger: null }

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

function ledgerOf(v: unknown): DayLedger | null {
  if (!isRecord(v) || typeof v.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v.day)) return null
  if (!finite(v.played) || v.played < 0 || !Number.isSafeInteger(v.saves) || (v.saves as number) < 0 || !finite(v.last)) return null
  const waits = Array.isArray(v.waits) ? v.waits.flatMap((w) => (isRecord(w) && typeof w.key === 'string' && finite(w.since) ? [{ key: w.key, since: w.since }] : [])) : []
  return { day: v.day, played: v.played, saves: v.saves as number, waits, last: v.last }
}

/** Saved preferences as Mission Control reads them. */
export function parsePreferences(saved: unknown): Preferences {
  if (!isRecord(saved) || saved.v !== 1) return DEFAULT_PREFERENCES
  const sound = isRecord(saved.sound) ? saved.sound : {}
  return {
    v: 1,
    sound: {
      on: sound.on === true,
      volume: finite(sound.volume) ? Math.min(1, Math.max(0, sound.volume)) : DEFAULT_VOLUME,
    },
    goal: finite(saved.goal) && saved.goal > 0 ? Math.round(saved.goal) : DEFAULT_GOAL,
    best: finite(saved.best) && saved.best >= 0 ? Math.floor(saved.best) : 0,
    ledger: ledgerOf(saved.ledger),
  }
}
