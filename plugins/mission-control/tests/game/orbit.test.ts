import { describe, expect, it } from 'vitest'
import { SatelliteState, type Satellite } from '../../src/game/types'
import {
  allClear,
  MAX_MOONS,
  MOON_ORBIT,
  moonOverflow,
  moonPlaces,
  CENTRE,
  CORE_RADIUS,
  CRASH_MS,
  DECAY_MS,
  HIGH_ORBIT,
  LANDING_RADIUS,
  LOW_ORBIT,
  ORBIT_PERIOD,
  QUIET_AFTER_MS,
  QUIET_LOW_MS,
  altitude,
  health,
  quietFor,
  SATELLITE_RADIUS,
  crashAt,
  crashedBetween,
  decayFraction,
  decayRadius,
  isDormant,
  landedAngles,
  orbitAnchor,
  transferLead,
  orbitPhase,
  saveLeft,
  Transfer,
  TRANSFER_MS,
  transferMs,
  transferring,
  type SatellitePlace,
  type TransferFrom,
  OrbitPhase as Phase,
  polar,
  satellitePlace,
  savesBetween,
  startAngle,
  waitQueue,
} from '../../src/game/orbit'
import { CRASH_AFTER_MS, DORMANT_AFTER_MS, SAVE_WINDOW_MS } from '../../src/game/score'

const NOW = Date.parse('2026-12-11T15:00:00Z')
const MINUTE_MS = 60_000

const sat = (over: Partial<Satellite> & Pick<Satellite, 'key' | 'state'>): Satellite => ({
  ref: over.key,
  moons: [],
  title: over.key,
  provider: 'claude',
  dormant: false,
  since: NOW,
  background: false,
  ...over,
})

const distance = (p: { x: number; y: number }) => Math.hypot(p.x - CENTRE, p.y - CENTRE)

describe('decay', () => {
  it('falls from HIGH_ORBIT to the core in step with the time waited, and no further', () => {
    const surface = CORE_RADIUS + SATELLITE_RADIUS
    expect(decayRadius(0)).toBe(HIGH_ORBIT)
    expect(decayRadius(DECAY_MS / 2)).toBeCloseTo((HIGH_ORBIT + surface) / 2)
    expect(decayRadius(DECAY_MS)).toBe(surface)
    expect(decayRadius(2 * DECAY_MS)).toBe(surface)
    // A clock a little behind main's never lifts it above where it starts.
    expect(decayRadius(-MINUTE_MS)).toBe(HIGH_ORBIT)
    expect([0, 1, 2, 3].map((n) => decayFraction((n * DECAY_MS) / 3))).toEqual([0, 1 / 3, 2 / 3, 1])
  })

  it('crashes when scoring does (10 minutes of waiting), plays the crash, then lies wrecked', () => {
    const waiting = sat({ key: 'n', state: SatelliteState.NeedsYou, since: NOW })
    expect(DECAY_MS).toBe(CRASH_AFTER_MS)
    expect(crashAt(waiting)).toBe(NOW + DECAY_MS)
    expect(orbitPhase(waiting, NOW + DECAY_MS - 1)).toBe('decaying')
    expect(orbitPhase(waiting, NOW + DECAY_MS)).toBe('crashing')
    expect(orbitPhase(waiting, NOW + DECAY_MS + CRASH_MS - 1)).toBe('crashing')
    expect(orbitPhase(waiting, NOW + DECAY_MS + CRASH_MS)).toBe('crashed')
    expect(orbitPhase(sat({ key: 'w', state: SatelliteState.Working, since: NOW - 2 * DECAY_MS }), NOW)).toBe(SatelliteState.Working)
    expect(orbitPhase(sat({ key: 'l', state: SatelliteState.Landed, since: NOW - 2 * DECAY_MS }), NOW)).toBe(SatelliteState.Landed)
  })

  it('names each crash once as the clock steps over it, and only waiting satellites crash', () => {
    const sats = [
      sat({ key: 'a', state: SatelliteState.NeedsYou, since: NOW - DECAY_MS + MINUTE_MS }),
      sat({ key: 'b', state: SatelliteState.NeedsYou, since: NOW - DECAY_MS - MINUTE_MS }),
      sat({ key: 'w', state: SatelliteState.Working, since: NOW - 2 * DECAY_MS }),
    ]
    expect(crashedBetween(sats, NOW, NOW + MINUTE_MS).map((s) => s.key)).toEqual(['a'])
    expect(crashedBetween(sats, NOW + MINUTE_MS, NOW + 2 * MINUTE_MS)).toEqual([])
    // One already down before the field started looking is not a new crash.
    expect(crashedBetween(sats, NOW, NOW).map((s) => s.key)).toEqual([])
  })
})

describe('satellitePlace', () => {
  it('flies an active working satellite at HIGH_ORBIT whatever its provider, lapping once per ORBIT_PERIOD', () => {
    const s = sat({ key: 'w', state: SatelliteState.Working, provider: 'codex' })
    const at = satellitePlace(s, { now: NOW, t: NOW, landed: new Map() })
    expect(at.phase).toBe('working')
    expect(distance(at)).toBeCloseTo(HIGH_ORBIT)
    expect(distance(satellitePlace(sat({ key: 'w', state: SatelliteState.Working, provider: 'gemini' }), { now: NOW, t: NOW, landed: new Map() }))).toBeCloseTo(HIGH_ORBIT)
    const lap = satellitePlace(s, { now: NOW, t: NOW + ORBIT_PERIOD, landed: new Map() })
    expect(lap.x).toBeCloseTo(at.x)
    expect(lap.y).toBeCloseTo(at.y)
    expect(satellitePlace(s, { now: NOW, t: NOW + ORBIT_PERIOD / 2, landed: new Map() }).x).toBeCloseTo(2 * CENTRE - at.x)
  })

  it('sinks a working satellite as it goes quiet, keeping its pace, and keeps a struggling one still at LOW_ORBIT', () => {
    const quiet = sat({ key: 'q', state: SatelliteState.Working, since: NOW - QUIET_LOW_MS })
    const sunk = satellitePlace(quiet, { now: NOW, t: NOW, landed: new Map() })
    expect(distance(sunk)).toBeCloseTo(altitude(health(quiet, NOW)))
    expect(distance(sunk)).toBeLessThan(HIGH_ORBIT)
    expect(distance(sunk)).toBeGreaterThan(LOW_ORBIT)
    expect(satellitePlace(quiet, { now: NOW, t: NOW + ORBIT_PERIOD / 2, landed: new Map() }).angle - sunk.angle).toBeCloseTo(Math.PI)
    const struggling = sat({ key: 's', state: SatelliteState.Struggling, since: NOW - MINUTE_MS })
    const low = satellitePlace(struggling, { now: NOW, t: NOW, landed: new Map() })
    expect(low.phase).toBe('struggling')
    expect(distance(low)).toBeCloseTo(LOW_ORBIT)
    expect(satellitePlace(struggling, { now: NOW + MINUTE_MS, t: NOW + MINUTE_MS, landed: new Map() })).toEqual(low)
  })

  it('holds still while animation time does, whatever real time does', () => {
    const working = sat({ key: 'w', state: SatelliteState.Working })
    const waiting = sat({ key: 'n', state: SatelliteState.NeedsYou, since: NOW - 5 * MINUTE_MS })
    for (const s of [working, waiting]) {
      const a = satellitePlace(s, { now: NOW, t: NOW, landed: new Map() })
      const b = satellitePlace(s, { now: NOW + 1000, t: NOW, landed: new Map() })
      expect(Math.atan2(b.y - CENTRE, b.x - CENTRE)).toBeCloseTo(Math.atan2(a.y - CENTRE, a.x - CENTRE))
    }
  })

  it('draws a waiting satellite at its decayed radius, leaving the ring where it was circling, and on the core once crashed', () => {
    const since = NOW - 10 * MINUTE_MS
    const working = satellitePlace(sat({ key: 'n', state: SatelliteState.Working }), { now: since, t: since, landed: new Map() })
    const asked = satellitePlace(sat({ key: 'n', state: SatelliteState.NeedsYou, since }), { now: since, t: since, landed: new Map() })
    expect(asked.x).toBeCloseTo(working.x)
    expect(asked.y).toBeCloseTo(working.y)
    const waiting = sat({ key: 'n', state: SatelliteState.NeedsYou, since })
    expect(distance(satellitePlace(waiting, { now: NOW, t: NOW, landed: new Map() }))).toBeCloseTo(decayRadius(10 * MINUTE_MS))
    expect(distance(satellitePlace(waiting, { now: since + DECAY_MS + CRASH_MS, t: NOW, landed: new Map() }))).toBeCloseTo(CORE_RADIUS + SATELLITE_RADIUS)
  })

  it('starts the spiral from where it circled on the animation clock, however far that lags real time', () => {
    // Animation time is 40 minutes behind (the window was hidden); the session asked Chad at real time `since`.
    const lag = 40 * MINUTE_MS
    const since = NOW
    const working = satellitePlace(sat({ key: 'n', state: SatelliteState.Working }), { now: since, t: since - lag, landed: new Map() })
    const waiting = sat({ key: 'n', state: SatelliteState.NeedsYou, since })
    const asked = satellitePlace(waiting, { now: since, t: since - lag, landed: new Map(), waitStart: since - lag })
    expect(asked.x).toBeCloseTo(working.x)
    expect(asked.y).toBeCloseTo(working.y)
    // And it turns as it falls, rather than dropping straight in.
    const later = satellitePlace(waiting, { now: since + 10_000, t: since - lag + 10_000, landed: new Map(), waitStart: since - lag })
    expect(later.angle).not.toBeCloseTo(asked.angle)
  })

  it('spirals faster as it falls', () => {
    const s = sat({ key: 'n', state: SatelliteState.NeedsYou, since: NOW })
    const sweep = (waited: number) => {
      const a = satellitePlace(s, { now: NOW + waited, t: NOW + waited, landed: new Map() }).angle
      return satellitePlace(s, { now: NOW + waited, t: NOW + waited + 1000, landed: new Map() }).angle - a
    }
    expect(sweep(0.8 * DECAY_MS)).toBeGreaterThan(sweep(0.1 * DECAY_MS))
  })

  it('parks a landed satellite where it asked to land, and stays put while time moves on', () => {
    const sats = [sat({ key: 'l', state: SatelliteState.Landed }), sat({ key: 'w', state: SatelliteState.Working })]
    const angles = landedAngles(sats, new Map([['l', 1]]))
    expect([...angles]).toEqual([['l', 1]])
    const place = satellitePlace(sats[0]!, { now: NOW, t: NOW + 5000, landed: angles })
    expect(place.phase).toBe('landed')
    expect(distance(place)).toBeCloseTo(LANDING_RADIUS)
    expect(place.angle).toBe(1)
    expect(satellitePlace(sats[0]!, { now: NOW + MINUTE_MS, t: NOW + MINUTE_MS, landed: angles })).toEqual(place)
  })

  it('moves a later landing clockwise clear of one already down, never the one already down', () => {
    const early = sat({ key: 'early', state: SatelliteState.Landed, since: NOW - 9 * MINUTE_MS })
    const late = sat({ key: 'late', state: SatelliteState.Landed, since: NOW - MINUTE_MS })
    const angles = landedAngles([late, early], new Map([['early', 1], ['late', 1.02]]))
    expect(angles.get('early')).toBe(1)
    const gap = angles.get('late')! - 1
    // Clear of it by at least two discs, and no further than it had to go.
    expect(gap * LANDING_RADIUS).toBeGreaterThanOrEqual(2 * SATELLITE_RADIUS)
    expect(gap).toBeLessThan(0.2)
  })

  it('spreads a ring too full to keep each where it landed evenly from the top, oldest first', () => {
    const sats = Array.from({ length: 60 }, (_, i) => sat({ key: `l${String(i).padStart(2, '0')}`, state: SatelliteState.Landed, since: NOW + i }))
    const angles = landedAngles(sats)
    expect(angles.get('l00')).toBe(-Math.PI / 2)
    expect(angles.get('l30')).toBeCloseTo(Math.PI / 2)
  })
})

describe('orbitAnchor', () => {
  const at = (angle: number, phase: Phase): SatellitePlace => ({ ...polar(HIGH_ORBIT, angle), radius: HIGH_ORBIT, angle, phase })
  const LAP = (2 * Math.PI) / ORBIT_PERIOD
  // Where the anchor puts a satellite whose new orbit had it at `live` under `anchor`.
  const target = (live: SatellitePlace, anchor: number, was: number) => live.angle + anchor - was

  it('carries straight on when its new orbit turns at the speed it had: no swing at all, so no speed-up', () => {
    // A working satellite starts to wait: its fall leaves from where it circled, at the working pace.
    expect(transferLead(LAP, at(1, Phase.Decaying))).toBeCloseTo(0)
    expect(Math.cos(target(at(1, Phase.Decaying), orbitAnchor(at(1, Phase.Working), at(1, Phase.Decaying), 0.2, LAP), 0.2) - 1)).toBeCloseTo(1)
  })

  it('lands a parking satellite where its own motion carries it, and starts one speeding up a little behind', () => {
    const coast = (LAP * TRANSFER_MS) / 2
    const parked = at(0.5, Phase.Dormant)
    expect(Math.cos(target(parked, orbitAnchor(at(1, Phase.Working), parked, 0, LAP), 0) - (1 + coast))).toBeCloseTo(1)
    const working = at(0.5, Phase.Working)
    expect(Math.cos(target(working, orbitAnchor(at(1, Phase.Landed), working, 0, 0), 0) - (1 - coast))).toBeCloseTo(1)
  })

  it('goes on past another satellite at its height to the first clear spot, faster but never a lap', () => {
    const parked = at(0.5, Phase.Dormant)
    const lead = 1 + (LAP * TRANSFER_MS) / 2
    const blocker = at(lead, Phase.Working)
    const spot = target(parked, orbitAnchor(at(1, Phase.Working), parked, 0, LAP, [blocker]), 0)
    const ahead = (((spot - lead) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)
    expect(ahead * HIGH_ORBIT).toBeGreaterThanOrEqual(2 * SATELLITE_RADIUS)
    expect(ahead).toBeLessThan(0.3)
    // One at another height, or landed, is no obstacle.
    for (const other of [{ ...blocker, radius: LOW_ORBIT }, { ...blocker, phase: Phase.Landed }]) {
      expect(Math.cos(target(parked, orbitAnchor(at(1, Phase.Working), parked, 0, LAP, [other]), 0) - lead)).toBeCloseTo(1)
    }
  })
})

describe('health', () => {
  it('is full while a working session is active, sinks evenly once it is quiet, and stops well above struggling', () => {
    const working = (quietMin: number) => sat({ key: 'w', state: SatelliteState.Working, since: NOW - quietMin * MINUTE_MS })
    expect(health(working(0), NOW)).toBe(1)
    expect(health(sat({ key: 'w', state: SatelliteState.Working, since: NOW - QUIET_AFTER_MS + 1 }), NOW)).toBe(1)
    const floor = health(sat({ key: 'w', state: SatelliteState.Working, since: NOW - QUIET_LOW_MS }), NOW)
    expect(floor).toBeGreaterThan(0)
    expect(floor).toBeLessThan(1)
    expect(health(sat({ key: 'w', state: SatelliteState.Working, since: NOW - 2 * QUIET_LOW_MS }), NOW)).toBe(floor)
    const mid = health(sat({ key: 'w', state: SatelliteState.Working, since: NOW - (QUIET_AFTER_MS + QUIET_LOW_MS) / 2 }), NOW)
    expect(mid).toBeCloseTo((1 + floor) / 2)
    expect(health(sat({ key: 's', state: SatelliteState.Struggling }), NOW)).toBe(0)
    expect([altitude(0), altitude(1), altitude(2)]).toEqual([LOW_ORBIT, HIGH_ORBIT, HIGH_ORBIT])
  })

  it('says how long a working session has been quiet, only once it counts', () => {
    expect(quietFor(sat({ key: 'w', state: SatelliteState.Working, since: NOW - MINUTE_MS }), NOW)).toBe(0)
    expect(quietFor(sat({ key: 'w', state: SatelliteState.Working, since: NOW - 12 * MINUTE_MS }), NOW)).toBe(12 * MINUTE_MS)
    expect(quietFor(sat({ key: 'n', state: SatelliteState.NeedsYou, since: NOW - 12 * MINUTE_MS }), NOW)).toBe(0)
  })
})

describe('geometry', () => {
  it('keeps the health band clear of the core and inside the landing ring, and the field in its square', () => {
    expect(LOW_ORBIT).toBeGreaterThan(CORE_RADIUS + 2 * SATELLITE_RADIUS)
    expect(HIGH_ORBIT).toBeGreaterThan(LOW_ORBIT)
    expect(HIGH_ORBIT).toBeLessThan(LANDING_RADIUS - SATELLITE_RADIUS)
    expect(LANDING_RADIUS + SATELLITE_RADIUS).toBeLessThanOrEqual(CENTRE)
  })

  it('gives each key its own stable start angle', () => {
    expect(startAngle('claude:s1')).toBe(startAngle('claude:s1'))
    expect(startAngle('claude:s1')).not.toBe(startAngle('claude:s2'))
    expect(startAngle('x')).toBeGreaterThanOrEqual(0)
    expect(startAngle('x')).toBeLessThan(2 * Math.PI)
  })
})

describe('moons', () => {
  const at = { x: 100, y: 120 }
  const dist = (p: { x: number; y: number }) => Math.hypot(p.x - at.x, p.y - at.y)

  it('spreads moons evenly round their satellite, clear of it, and draws at most MAX_MOONS', () => {
    const three = moonPlaces('claude:s1', at, 3, 0, false)
    expect(three).toHaveLength(3)
    three.forEach((p) => expect(dist(p)).toBeCloseTo(MOON_ORBIT))
    const gaps = three.map((p, i) => Math.hypot(p.x - three[(i + 1) % 3]!.x, p.y - three[(i + 1) % 3]!.y))
    gaps.forEach((g) => expect(g).toBeCloseTo(gaps[0]!))
    expect(MOON_ORBIT).toBeGreaterThan(SATELLITE_RADIUS)
    expect(moonPlaces('claude:s1', at, 9, 0, false)).toHaveLength(MAX_MOONS)
    expect([moonOverflow(3), moonOverflow(MAX_MOONS), moonOverflow(MAX_MOONS + 4)]).toEqual([0, 0, 4])
  })

  it('turns them on animation time only while moving', () => {
    expect(moonPlaces('claude:s1', at, 2, 0, true)).not.toEqual(moonPlaces('claude:s1', at, 2, 1_000, true))
    expect(moonPlaces('claude:s1', at, 2, 0, false)).toEqual(moonPlaces('claude:s1', at, 2, 1_000, false))
  })

  it('gives each moon its angle round its satellite', () => {
    for (const m of moonPlaces('claude:s1', at, 3, 1_234, true)) {
      expect(m.x).toBeCloseTo(at.x + MOON_ORBIT * Math.cos(m.angle))
      expect(m.y).toBeCloseTo(at.y + MOON_ORBIT * Math.sin(m.angle))
    }
  })

})

describe('dormant waits', () => {
  it('goes dormant when main says so or once the wait reaches DORMANT_AFTER_MS, and only while it waits', () => {
    const since = NOW - DORMANT_AFTER_MS
    expect(orbitPhase(sat({ key: 'a', state: SatelliteState.NeedsYou, since: since + 1 }), NOW)).toBe('crashed')
    expect(orbitPhase(sat({ key: 'a', state: SatelliteState.NeedsYou, since }), NOW)).toBe('dormant')
    expect(orbitPhase(sat({ key: 'a', state: SatelliteState.NeedsYou, since: NOW, dormant: true }), NOW)).toBe('dormant')
    expect(isDormant(sat({ key: 'a', state: SatelliteState.Working, since }), NOW)).toBe(false)
  })

  it('never crashes', () => {
    const asleep = sat({ key: 'a', state: SatelliteState.NeedsYou, since: NOW - DECAY_MS, dormant: true })
    expect(crashedBetween([asleep], NOW - 1, NOW)).toEqual([])
  })

  it('sits still at HIGH_ORBIT at its own angle', () => {
    const asleep = sat({ key: 'a', state: SatelliteState.NeedsYou, provider: 'codex', since: NOW - DORMANT_AFTER_MS })
    const at = satellitePlace(asleep, { now: NOW, t: NOW, landed: new Map() })
    const later = satellitePlace(asleep, { now: NOW + 60_000, t: NOW + 60_000, landed: new Map() })
    expect(distance(at)).toBeCloseTo(HIGH_ORBIT)
    expect(at.angle).toBeCloseTo(startAngle('a'))
    expect(later).toEqual({ ...at, phase: 'dormant' })
  })
})

describe('saves', () => {
  it('counts down the save window from the ask, and has none for other states or dormant waits', () => {
    expect(saveLeft(sat({ key: 'a', state: SatelliteState.NeedsYou, since: NOW - MINUTE_MS }), NOW)).toBe(SAVE_WINDOW_MS - MINUTE_MS)
    expect(saveLeft(sat({ key: 'a', state: SatelliteState.NeedsYou, since: NOW - SAVE_WINDOW_MS }), NOW)).toBe(0)
    expect(saveLeft(sat({ key: 'a', state: SatelliteState.Working, since: NOW }), NOW)).toBe(0)
    expect(saveLeft(sat({ key: 'a', state: SatelliteState.NeedsYou, since: NOW, dormant: true }), NOW)).toBe(0)
  })

  it('finds the waits a later snapshot ended inside their window (answered, or off the field), and not ones still waiting or too late', () => {
    const answered = sat({ key: 'a', state: SatelliteState.NeedsYou, since: NOW - MINUTE_MS })
    const askedAgain = sat({ key: 'b', state: SatelliteState.NeedsYou, since: NOW - MINUTE_MS })
    const still = sat({ key: 'c', state: SatelliteState.NeedsYou, since: NOW - MINUTE_MS })
    const gone = sat({ key: 'd', state: SatelliteState.NeedsYou, since: NOW - MINUTE_MS })
    const late = sat({ key: 'e', state: SatelliteState.NeedsYou, since: NOW - SAVE_WINDOW_MS - 1 })
    const after = [
      { ...answered, state: SatelliteState.Working, since: NOW },
      { ...askedAgain, since: NOW },
      still,
      { ...late, state: SatelliteState.Landed, since: NOW },
    ]
    // A card's wait start is its newest activity, so a session still waiting with a new start has not been answered.
    expect(savesBetween([answered, askedAgain, still, gone, late], after, NOW).map((s) => s.key)).toEqual(['a', 'd'])
  })
})

describe('waitQueue', () => {
  it('puts live waits soonest to crash first, and leaves out dormant ones and everything else', () => {
    const sats = [
      sat({ key: 'fresh', state: SatelliteState.NeedsYou, since: NOW - MINUTE_MS }),
      sat({ key: 'busy', state: SatelliteState.Working }),
      sat({ key: 'asleep-new', state: SatelliteState.NeedsYou, since: NOW - 2 * MINUTE_MS, dormant: true }),
      sat({ key: 'old', state: SatelliteState.NeedsYou, since: NOW - 10 * MINUTE_MS }),
      sat({ key: 'asleep-old', state: SatelliteState.NeedsYou, since: NOW - DORMANT_AFTER_MS - MINUTE_MS }),
      sat({ key: 'down', state: SatelliteState.Landed }),
    ]
    expect(waitQueue(sats, NOW).map((s) => s.key)).toEqual(['old', 'fresh'])
  })
})

describe('allClear', () => {
  const waiting = (key: string, over: Partial<Satellite> = {}) => sat({ key, state: SatelliteState.NeedsYou, since: NOW - MINUTE_MS, ...over })
  const working = (key: string) => sat({ key, state: SatelliteState.Working })

  it('is clear once the last live wait is answered or gone, and not while one is left', () => {
    expect(allClear(['a'], [working('a')], NOW)).toBe(true)
    expect(allClear(['a', 'b'], [working('a')], NOW)).toBe(true)
    expect(allClear(['a', 'b'], [working('a'), waiting('b')], NOW)).toBe(false)
    expect(allClear(['a'], [working('a'), waiting('c')], NOW)).toBe(false)
  })

  it('is never clear from an empty queue, nor when a wait only went dormant', () => {
    expect(allClear([], [working('a')], NOW)).toBe(false)
    expect(allClear(['a'], [waiting('a', { dormant: true })], NOW)).toBe(false)
    expect(allClear(['a'], [waiting('a', { since: NOW - DORMANT_AFTER_MS - MINUTE_MS })], NOW)).toBe(false)
    // A dormant wait elsewhere does not hold the queue open.
    expect(allClear(['a'], [working('a'), waiting('z', { dormant: true })], NOW)).toBe(true)
  })
})

describe('transferring', () => {
  const at = (radius: number, angle: number, phase: Phase): SatellitePlace => ({ ...polar(radius, angle), radius, angle, phase })
  const T = 1_000_000

  it('boosts a satellite that lands out to the landing ring, showing its new phase at once, and settles in its slot', () => {
    const transfers = new Map<string, TransferFrom>()
    const working = at(HIGH_ORBIT, 0, Phase.Working)
    const landedAt = at(LANDING_RADIUS, 0.2, Phase.Landed)

    const start = transferring('a', landedAt, working, transfers, T)
    expect(start.transfer).toBe(Transfer.Boost)
    expect(start.place).toMatchObject({ radius: HIGH_ORBIT, angle: 0, phase: Phase.Landed })
    const ms = transferMs(transfers.get('a')!)

    const mid = transferring('a', landedAt, start.place, transfers, T + ms / 2)
    expect(mid.place.radius).toBeGreaterThan(HIGH_ORBIT)
    expect(mid.place.radius).toBeLessThan(LANDING_RADIUS)

    const end = transferring('a', landedAt, mid.place, transfers, T + ms + 1)
    expect(end).toMatchObject({ place: landedAt, transfer: null, burn: false, wake: [] })
    expect(transfers.size).toBe(0)
  })

  it('joins an orbit that moves on from a little behind it without ever backing up, and ends where the orbit has it', () => {
    const transfers = new Map<string, TransferFrom>()
    const LAP = (2 * Math.PI) / ORBIT_PERIOD
    const landedAt = at(LANDING_RADIUS, 1, Phase.Landed)
    // Back to work: its orbit has it just behind where it rests (orbitAnchor's lead), and moves on at the working pace.
    const start = 1 + transferLead(0, at(HIGH_ORBIT, 0, Phase.Working))
    const working = (dt: number) => at(HIGH_ORBIT, start + LAP * dt, Phase.Working)
    let drawn = transferring('a', working(0), landedAt, transfers, T).place
    const ms = transferMs(transfers.get('a')!)
    let angle = drawn.angle
    for (let step = 1; step <= 40; step++) {
      const dt = (ms * step) / 40
      const { place } = transferring('a', working(dt), drawn, transfers, T + dt)
      expect(place.angle).toBeGreaterThanOrEqual(angle - 1e-9)
      angle = place.angle
      drawn = place
    }
    expect(angle).toBeCloseTo(working(ms).angle, 3)
  })

  it('follows its new place as that moves on, never backing up', () => {
    const transfers = new Map<string, TransferFrom>()
    const landedAt = at(LANDING_RADIUS, 1, Phase.Landed)
    const drawn = transferring('a', at(HIGH_ORBIT, 1, Phase.Working), landedAt, transfers, T).place
    const ms = transferMs(transfers.get('a')!)
    // Working moves on clockwise as its lap goes: the transfer ends where it has got to.
    const later = at(HIGH_ORBIT, 1 + 0.4, Phase.Working)
    expect(transferring('a', later, drawn, transfers, T + ms - 1).place.angle).toBeCloseTo(1.4, 2)
  })

  it('leaves its orbit at the speed it had and arrives at its new orbit’s, burning at each end and coasting between', () => {
    const transfers = new Map<string, TransferFrom>()
    const lap = (2 * Math.PI) / ORBIT_PERIOD
    // Working to landed: it starts at a working pace and comes to rest in its slot.
    const flying = at(HIGH_ORBIT, 0, Phase.Working)
    const slot = at(LANDING_RADIUS, 0.4, Phase.Landed)
    let drawn = transferring('a', slot, flying, transfers, T).place
    const ms = transferMs(transfers.get('a')!)
    const step = (from: number, live = slot) => {
      const one = transferring('a', live, drawn, transfers, T + from)
      drawn = one.place
      return one
    }
    const first = step(1)
    expect(first.place.angle / 1).toBeCloseTo(lap, 5)
    expect(first.burn).toBe(true)
    expect(first.wake).toHaveLength(6)
    expect(step(ms / 2).burn).toBe(false)
    const a = step(ms - 2).place.angle
    expect(step(ms - 1).place.angle - a).toBeCloseTo(0, 5)

    // Landed to working: from rest up to the working pace, which it carries on at.
    const back = new Map<string, TransferFrom>()
    const lapAt = (angle: number) => at(HIGH_ORBIT, angle, Phase.Working)
    drawn = transferring('b', lapAt(1), slot, back, T).place
    const msBack = transferMs(back.get('b')!)
    const start = transferring('b', lapAt(1 + lap), drawn, back, T + 1).place.angle - slot.angle
    expect(start).toBeCloseTo(0, 5)
    const near = (dt: number) => transferring('b', lapAt(1 + lap * dt), drawn, back, T + dt).place.angle
    expect(near(msBack - 1) - near(msBack - 2)).toBeCloseTo(lap, 5)
  })

  it('starts a second move mid-move at the speed it has there, not from rest', () => {
    const transfers = new Map<string, TransferFrom>()
    const slot = at(LANDING_RADIUS, 0.4, Phase.Landed)
    let drawn = transferring('a', slot, at(HIGH_ORBIT, 0, Phase.Working), transfers, T).place
    const ms = transferMs(transfers.get('a')!)
    drawn = transferring('a', slot, drawn, transfers, T + ms / 2).place
    const before = transferring('a', slot, drawn, transfers, T + ms / 2 + 1).place
    const speed = before.angle - drawn.angle
    // Back to work at once: the new move leaves at the speed the old one had.
    const working = at(HIGH_ORBIT, before.angle + 0.2, Phase.Working)
    transferring('a', working, before, transfers, T + ms / 2 + 1)
    expect(transfers.get('a')!.spin).toBeCloseTo(speed, 5)
  })

  it('leaves a satellite whose phase has not changed, or that is crashing, where its clocks put it', () => {
    const transfers = new Map<string, TransferFrom>()
    const working = at(HIGH_ORBIT, 0, Phase.Working)
    expect(transferring('a', working, at(HIGH_ORBIT, 1, Phase.Working), transfers, T)).toMatchObject({ place: working, transfer: null })
    expect(transferring('a', working, undefined, transfers, T)).toMatchObject({ place: working, transfer: null })

    const crashing = at(CORE_RADIUS, 2, Phase.Crashing)
    expect(transferring('a', crashing, at(60, 1.5, Phase.Decaying), transfers, T)).toMatchObject({ place: crashing, transfer: null })
    expect(transfers.size).toBe(0)
  })
})
