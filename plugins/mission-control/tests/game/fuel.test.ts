import { describe, expect, it } from 'vitest'
import { FUEL_MIN_SPAN_MS, FUEL_WINDOW_MS, FuelLog, RUNAWAY_USD_PER_HOUR } from '../../src/game/fuel'

const MINUTE_MS = 60_000
const T0 = Date.parse('2026-12-11T15:00:00Z')
const at = (min: number) => T0 + min * MINUTE_MS
const clean = (usd: number) => ({ usd, partial: false })

describe('FuelLog', () => {
  it('has no burn until FUEL_MIN_SPAN_MS of samples, then dollars an hour over the window', () => {
    const log = new FuelLog()
    expect(log.record('a', clean(1), true, at(0))).toEqual({ usdPerHour: null, runaway: false })
    expect(log.record('a', clean(1.5), true, at(FUEL_MIN_SPAN_MS / MINUTE_MS - 1)).usdPerHour).toBeNull()
    // $1 over 10 minutes is $6 an hour.
    expect(log.record('a', clean(2), true, at(10)).usdPerHour).toBeCloseTo(6)
  })

  it('measures only the last window: samples older than it drop out', () => {
    const log = new FuelLog()
    log.record('a', clean(0), true, at(0))
    log.record('a', clean(10), true, at(10))
    // From minute 10 to 25 it rose $1: the first $10 is out of the window.
    expect(log.record('a', clean(11), true, at(10 + FUEL_WINDOW_MS / MINUTE_MS)).usdPerHour).toBeCloseTo(4)
  })

  it('measures a cost that held still from the window’s start, not from when it last changed', () => {
    const log = new FuelLog()
    for (let m = 0; m <= 20; m++) log.record('a', clean(0), true, at(m))
    // Flat at $0 until minute 25: $1 over the window from minute 10 is $4 an hour.
    expect(log.record('a', clean(1), true, at(25)).usdPerHour).toBeCloseTo(4)
  })

  it('never samples a partial cost, and starts over when a cost falls', () => {
    const log = new FuelLog()
    log.record('a', clean(5), true, at(0))
    expect(log.record('a', { usd: 50, partial: true }, true, at(6))).toMatchObject({ usdPerHour: null })
    expect(log.record('a', clean(6), true, at(10)).usdPerHour).toBeCloseTo(6)
    expect(log.record('a', clean(1), true, at(12)).usdPerHour).toBeNull()
  })

  it('calls a full window of heavy burn while working a runaway, and never one that is not working', () => {
    const log = new FuelLog()
    const perMinute = RUNAWAY_USD_PER_HOUR / 60
    for (let m = 0; m <= 15; m++) log.record('w', clean(m * perMinute), true, at(m))
    expect(log.record('w', clean(16 * perMinute), true, at(16)).runaway).toBe(true)
    expect(log.record('w', clean(17 * perMinute), false, at(17)).runaway).toBe(false)
    // Heavy, but only for six minutes: not yet a runaway.
    const brief = new FuelLog()
    brief.record('b', clean(0), true, at(0))
    expect(brief.record('b', clean(6 * perMinute * 3), true, at(6)).runaway).toBe(false)
  })

  it('forgets a key not seen for a window', () => {
    const log = new FuelLog()
    log.record('a', clean(0), true, at(0))
    log.prune(at(FUEL_WINDOW_MS / MINUTE_MS + 1))
    log.record('a', clean(3), true, at(20))
    expect(log.record('a', clean(3.5), true, at(26)).usdPerHour).toBeCloseTo(5)
  })
})
