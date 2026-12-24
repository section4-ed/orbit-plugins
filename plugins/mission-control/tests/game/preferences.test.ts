import { describe, expect, it } from 'vitest'
import { DEFAULT_PREFERENCES, parsePreferences } from '../../src/game/preferences'

describe('parsePreferences', () => {
  it('reads what Mission Control saved', () => {
    const saved = {
      v: 1,
      sound: { on: true, volume: 0.3 },
      goal: 400,
      best: 512,
      ledger: { day: '2026-12-21', played: 12.5, saves: 2, waits: [{ key: 'w', since: 1 }], last: 2 },
    }
    expect(parsePreferences(saved)).toEqual(saved)
  })

  it('falls back field by field for what does not fit, and wholesale for another version or none', () => {
    expect(parsePreferences({ v: 1, sound: { on: 'yes', volume: 4 }, goal: -5, best: 'x', ledger: { day: 'today' } })).toEqual({
      ...DEFAULT_PREFERENCES,
      sound: { on: false, volume: 1 },
    })
    expect(parsePreferences({ v: 2, goal: 400 })).toEqual(DEFAULT_PREFERENCES)
    expect(parsePreferences(undefined)).toEqual(DEFAULT_PREFERENCES)
  })
})
