import { describe, expect, it } from 'vitest'
import {
  CRASH_AFTER_MS,
  dayPoints,
  DORMANT_AFTER_MS,
  freshDay,
  fieldStatus,
  localDay,
  multiplier,
  SAVE_POINTS,
  SAVE_WINDOW_MS,
  step,
  WAIT_GRACE_MS,
  WATCH_GAP_MS,
  type DayLedger,
} from '../../src/game/score'
import { SatelliteState, type Satellite } from '../../src/game/types'

const NOW = new Date(2026, 11, 21, 15, 0, 0).getTime()
const MINUTE = 60_000
const SECOND = 1_000

const sat = (key: string, state: SatelliteState, since = NOW - MINUTE, over: Partial<Satellite> = {}): Satellite => ({
  key,
  ref: key,
  title: key,
  provider: 'claude',
  state,
  since,
  background: false,
  moons: [],
  ...over,
})
const working = (key: string) => sat(key, SatelliteState.Working)
const waiting = (key: string, since: number) => sat(key, SatelliteState.NeedsYou, since)

/** Steps the ledger forward a second at a time over `ms`, against the same field. */
function watch(ledger: DayLedger, sats: Satellite[], from: number, ms: number): DayLedger {
  let next = ledger
  for (let at = from + SECOND; at <= from + ms; at += SECOND) next = step(next, sats, at)
  return next
}

describe('multiplier', () => {
  it('adds a step for each session working beyond the first, up to the cap, and is 1 while a wait has crashed', () => {
    expect([0, 1, 2, 3, 6, 20].map((n) => multiplier(n))).toEqual([1, 1, 1.2, 1.4, 2, 2])
    expect(multiplier(4, true)).toBe(1)
  })

  it('reads the field: a crashed live wait breaks it, a dormant one does not', () => {
    const three = [working('a'), working('b'), working('c')]
    expect(fieldStatus(three, NOW)).toMatchObject({ working: 3, crashed: false, multiplier: 1.4, live: [] })
    expect(fieldStatus([...three, waiting('w', NOW - CRASH_AFTER_MS)], NOW)).toMatchObject({ crashed: true, multiplier: 1 })
    const asleep = fieldStatus([...three, waiting('w', NOW - DORMANT_AFTER_MS)], NOW)
    expect(asleep).toMatchObject({ crashed: false, multiplier: 1.4, live: [] })
  })
})

describe('step', () => {
  it('keeps the day when the clock steps back, scoring nothing for that look', () => {
    const today = watch(freshDay(NOW), [working('a')], NOW, 10 * MINUTE)
    const back = step(today, [working('a')], today.last - 2 * SECOND)
    expect(back).toMatchObject({ day: today.day, played: today.played, saves: today.saves, last: today.last - 2 * SECOND })
  })

  it('scores agent-minutes times the multiplier for watched time', () => {
    const ledger = watch(freshDay(NOW), [working('a'), working('b'), working('c')], NOW, 10 * MINUTE)
    // 3 sessions for 10 minutes at x1.4.
    expect(dayPoints(ledger)).toBe(42)
  })

  it('scores nothing for a gap longer than WATCH_GAP_MS (the tab was hidden or closed)', () => {
    const sats = [working('a'), working('b')]
    const before = step(freshDay(NOW), sats, NOW + SECOND)
    const after = step(before, sats, NOW + SECOND + WATCH_GAP_MS + 1)
    expect(after.played).toBe(before.played)
    expect(after.last).toBe(NOW + SECOND + WATCH_GAP_MS + 1)
  })

  it('charges a minute a minute for a live wait past its grace, never below zero', () => {
    const since = NOW - WAIT_GRACE_MS
    const one = [working('a'), waiting('w', since)]
    // One working session earns a point a minute, the wait past its grace costs one: even.
    expect(dayPoints(watch(freshDay(NOW), one, NOW, 5 * MINUTE))).toBe(0)
    const alone = watch(freshDay(NOW), [waiting('w', since)], NOW, 5 * MINUTE)
    expect(alone.played).toBe(0)
  })

  it('counts a save for a wait answered inside its window, and none for one answered late', () => {
    let ledger = step(freshDay(NOW), [waiting('w', NOW - MINUTE), waiting('late', NOW - SAVE_WINDOW_MS - MINUTE)], NOW + SECOND)
    ledger = step(ledger, [working('w'), working('late')], NOW + 2 * SECOND)
    expect(ledger.saves).toBe(1)
    expect(dayPoints(ledger)).toBe(Math.floor(ledger.played) + SAVE_POINTS)
  })

  it('counts a save for a wait whose session left the field (idle after the answer)', () => {
    const ledger = step(step(freshDay(NOW), [waiting('w', NOW - MINUTE)], NOW + SECOND), [], NOW + 2 * SECOND)
    expect(ledger.saves).toBe(1)
  })

  it('counts no save while a session still waits, even when its card moves the wait start', () => {
    let ledger = step(freshDay(NOW), [waiting('w', NOW - MINUTE)], NOW + SECOND)
    ledger = step(ledger, [waiting('w', NOW)], NOW + 2 * SECOND)
    expect(ledger.saves).toBe(0)
    expect(ledger.waits).toEqual([{ key: 'w', since: NOW }])
  })

  it('starts a fresh ledger on a new local day', () => {
    const yesterday = watch(freshDay(NOW), [working('a')], NOW, 5 * MINUTE)
    const tomorrow = new Date(2026, 11, 22, 0, 0, 1).getTime()
    const ledger = step(yesterday, [working('a')], tomorrow)
    expect(ledger.day).toBe(localDay(tomorrow))
    expect(ledger.played).toBe(0)
    expect(ledger.saves).toBe(0)
  })
})
