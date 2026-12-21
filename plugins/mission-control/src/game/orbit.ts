import { SatelliteState, type Satellite } from './types'
import { CRASH_AFTER_MS, isDormant, isLiveWait, SAVE_WINDOW_MS, type Phased } from './score'

/**
 * The orbit field's geometry and motion, as pure functions of time: where each satellite is drawn, how a needs-you one
 * decays toward you and when it crashes. Positions are in field units: a square FIELD_SIZE across, you at its centre.
 * Two clocks feed them, both epoch ms: `now` (real time) moves decay and crashes, and `t` (animation time, which starts
 * at the real time and stops while the field is paused) moves satellites around their rings, so a paused field picks up
 * where it stopped rather than jumping.
 */

const MINUTE_MS = 60_000

/** How long a needs-you satellite takes to fall from HIGH_ORBIT to you: scoring's crash, so it hits the core as the combo breaks. */
export const DECAY_MS = CRASH_AFTER_MS
/** How long a crash plays before the satellite lies wrecked on the core. */
export const CRASH_MS = 2_400
/** How long a collected satellite takes to fly in to you. */
export const COLLECT_MS = 700

/** The field's width and height, in field units. */
export const FIELD_SIZE = 420
export const CENTRE = FIELD_SIZE / 2
/** You, at the centre. */
export const CORE_RADIUS = 26
/** A satellite's own radius: where a falling one touches the core. */
export const SATELLITE_RADIUS = 9
/**
 * Altitude is health: the nearer you, the more a session needs you. Landed ones wait outermost; a working one flies at
 * HIGH_ORBIT while it is active and sinks toward LOW_ORBIT as it goes quiet; a struggling one sits at LOW_ORBIT; a
 * waiting one falls from HIGH_ORBIT to the core, so how near the core it is says how long it has left, for every wait.
 */
export const HIGH_ORBIT = 160
export const LOW_ORBIT = 76
/** Where landed satellites wait to be collected: above every working one. */
export const LANDING_RADIUS = 194

/** Quiet for less than this, a working session is fully healthy. */
export const QUIET_AFTER_MS = 5 * MINUTE_MS
/** Quiet this long, a working session has sunk as far as quiet takes it (QUIET_FLOOR); then its turn reads as stopped. */
export const QUIET_LOW_MS = 30 * MINUTE_MS
/** The health a quiet working session sinks to: well above a struggling one, which went wrong rather than went quiet. */
const QUIET_FLOOR = 0.35

/**
 * How healthy a satellite is at `now`, 1 (flying high) to 0 (struggling): a working one loses health evenly once it has
 * been quiet QUIET_AFTER_MS, down to QUIET_FLOOR at QUIET_LOW_MS; a struggling one has none; every other state is 1.
 */
export function health(s: Pick<Satellite, 'state' | 'since'>, now: number): number {
  if (s.state === SatelliteState.Struggling) return 0
  if (s.state !== SatelliteState.Working) return 1
  const sinking = Math.min(1, Math.max(0, (timeInState(s, now) - QUIET_AFTER_MS) / (QUIET_LOW_MS - QUIET_AFTER_MS)))
  return 1 - sinking * (1 - QUIET_FLOOR)
}

/** How quiet a working satellite has gone, in ms past QUIET_AFTER_MS of silence; 0 while it is active or not working. */
export const quietFor = (s: Pick<Satellite, 'state' | 'since'>, now: number): number =>
  s.state === SatelliteState.Working && timeInState(s, now) >= QUIET_AFTER_MS ? timeInState(s, now) : 0

/** The radius a health flies at: LOW_ORBIT at 0, HIGH_ORBIT at 1. */
export const altitude = (h: number): number => LOW_ORBIT + (HIGH_ORBIT - LOW_ORBIT) * Math.min(1, Math.max(0, h))

/** Where a falling satellite ends: resting on the core's edge. */
const SURFACE = CORE_RADIUS + SATELLITE_RADIUS

/** How long a satellite has been in its state at `now`; never negative (a clock a little ahead of Orbit's). */
export const timeInState = (s: Pick<Satellite, 'since'>, now: number): number => Math.max(0, now - s.since)

/** How far a needs-you satellite has fallen, 0 (at HIGH_ORBIT) to 1 (on the core), after waiting `waitedMs`. */
export const decayFraction = (waitedMs: number): number => Math.min(1, Math.max(0, waitedMs / DECAY_MS))

/** A needs-you satellite's radius after waiting `waitedMs`: from HIGH_ORBIT straight down to the core, evenly over DECAY_MS. */
export const decayRadius = (waitedMs: number): number => HIGH_ORBIT - (HIGH_ORBIT - SURFACE) * decayFraction(waitedMs)

/** When a needs-you satellite crashes (epoch ms): DECAY_MS after it started waiting. */
export const crashAt = (s: Pick<Satellite, 'since'>): number => s.since + DECAY_MS

/** What orbitPhase reads of a satellite: `dormant` as the model last judged it (absent reads as not yet). */
// The wait rules live with scoring (score.ts), which reads them too.
export { isDormant, isLiveWait }

/**
 * What a satellite is doing at `now`, as the field draws it: a needs-you one is decaying until it crashes, crashing for
 * CRASH_MS, then crashed (a wreck on the core until you answers), and dormant once its wait is old enough to stop
 * counting (DORMANT_AFTER_MS): back at HIGH_ORBIT, still and faded. A struggling one is still at LOW_ORBIT.
 */
export enum OrbitPhase {
  Working = 'working',
  Decaying = 'decaying',
  Crashing = 'crashing',
  Crashed = 'crashed',
  Dormant = 'dormant',
  Landed = 'landed',
  Struggling = 'struggling',
}

/** The phase of a satellite that is not waiting on you: its state, as a phase. */
const SETTLED = {
  [SatelliteState.Working]: OrbitPhase.Working,
  [SatelliteState.Landed]: OrbitPhase.Landed,
  [SatelliteState.Struggling]: OrbitPhase.Struggling,
} as const

export function orbitPhase(s: Phased, now: number): OrbitPhase {
  if (s.state !== SatelliteState.NeedsYou) return SETTLED[s.state]
  if (isDormant(s, now)) return OrbitPhase.Dormant
  const after = now - crashAt(s)
  return after < 0 ? OrbitPhase.Decaying : after < CRASH_MS ? OrbitPhase.Crashing : OrbitPhase.Crashed
}

/**
 * The satellites that crashed between `from` (exclusive) and `to` (inclusive), so a caller stepping its clock forward
 * meets each crash once. A dormant one never crashes.
 */
export const crashedBetween = <S extends Phased>(sats: readonly S[], from: number, to: number): S[] =>
  sats.filter((s) => s.state === SatelliteState.NeedsYou && !s.dormant && crashAt(s) > from && crashAt(s) <= to)

/**
 * The live waits in the order to answer them (Mission Control's comms queue): soonest to crash, so oldest, first. A
 * dormant wait stopped counting, as the HUD's Waiting on you does: it is left out.
 */
export const waitQueue = <S extends Phased>(sats: readonly S[], now: number): S[] =>
  sats.filter((s) => isLiveWait(s, now)).sort((a, b) => crashAt(a) - crashAt(b))

/**
 * Whether the waits a queue held (`before`, its satellites' keys) were all cleared by `after` at `now`: it held some, no
 * live wait is left, and none of them only went dormant (still waiting, just out of the queue). The comms run's end.
 */
export const allClear = (before: readonly string[], after: readonly (Phased & { key: string })[], now: number): boolean =>
  before.length > 0 && waitQueue(after, now).length === 0 && !after.some((s) => s.state === SatelliteState.NeedsYou && before.includes(s.key))

/** How long a waiting satellite has left to be answered as a save (SAVE_WINDOW_MS from its start); 0 once it has none. */
export const saveLeft = (s: Phased, now: number): number =>
  isLiveWait(s, now) ? Math.max(0, SAVE_WINDOW_MS - timeInState(s, now)) : 0

/**
 * The waits in `before` that a later snapshot, `after`, shows ended inside the save window as of `at`: the session no
 * longer waiting, or off the field (idle after the answer). A card's wait start can move while it waits, so a new start
 * is not an answer. Scoring counts the same (score.ts); this is what the field shows.
 */
export function savesBetween<S extends Phased & Pick<Satellite, 'key'>>(before: readonly S[], after: readonly Pick<Satellite, 'key' | 'state' | 'since'>[], at: number): S[] {
  const waiting = new Set(after.filter((s) => s.state === SatelliteState.NeedsYou).map((s) => s.key))
  return before.filter((s) => saveLeft(s, at) > 0 && !waiting.has(s.key))
}

/**
 * How long one lap takes for a working satellite, at any altitude: speed says nothing, so every one circles at the same
 * pace. Only a falling one speeds up (spiralAngle), as it nears the core.
 */
export const ORBIT_PERIOD = 28_000

const TAU = Math.PI * 2

/** A stable angle for a key, so each satellite keeps its own place on its ring from one snapshot to the next. */
export function startAngle(key: string): number {
  let h = 2166136261
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619)
  return ((h >>> 0) / 2 ** 32) * TAU
}

/**
 * The angle a falling satellite has swept since it started waiting, at Kepler's pace from ORBIT_PERIOD at HIGH_ORBIT as
 * its radius shrinks: the integral of 2π / (ORBIT_PERIOD (r / HIGH_ORBIT)^1.5) over its wait, closed form since r falls
 * linearly. It starts at a working satellite's pace and speeds up as it nears the core.
 */
function spiralAngle(waitedMs: number): number {
  const fall = (HIGH_ORBIT - SURFACE) / DECAY_MS
  const k = (TAU / ORBIT_PERIOD) * HIGH_ORBIT ** 1.5
  return ((2 * k) / fall) * (decayRadius(waitedMs) ** -0.5 - HIGH_ORBIT ** -0.5)
}

/** `a` as an angle in [0, 2π). */
const turnOf = (a: number): number => ((a % TAU) + TAU) % TAU

/** How close two angles are, either way round. */
const apart = (a: number, b: number): number => Math.min(turnOf(a - b), turnOf(b - a))

/** The narrowest gap between two satellites flying at `radius`, as an angle: a disc and a little air. */
const gapAt = (radius: number): number => (2 * SATELLITE_RADIUS + 6) / radius

/** The narrowest gap between two landed satellites on the landing ring. */
const LANDED_GAP = gapAt(LANDING_RADIUS)

/**
 * The angles of the landed satellites on the landing ring. Each goes where it asked to (`wanted`: just ahead of where it
 * was when it landed; its key's start angle if the field never saw it fly), or the first free spot clockwise from
 * there, taken in the order they landed, so a landing never moves one already down. Only a ring too full for that
 * spreads them evenly from the top, oldest first.
 */
export function landedAngles(sats: readonly Pick<Satellite, 'key' | 'state' | 'since'>[], wanted: ReadonlyMap<string, number> = new Map()): Map<string, number> {
  const landed = sats.filter((s) => s.state === SatelliteState.Landed).sort((a, b) => a.since - b.since || a.key.localeCompare(b.key))
  if (landed.length * LANDED_GAP > TAU) return new Map(landed.map((s, i) => [s.key, -Math.PI / 2 + (TAU * i) / landed.length]))
  const placed = new Map<string, number>()
  for (const s of landed) {
    let angle = turnOf(wanted.get(s.key) ?? startAngle(s.key))
    // Each step clears one neighbour, moving only clockwise, so the ring's free room is always reached.
    for (let tries = 0; tries <= placed.size; tries++) {
      const near = [...placed.values()].find((other) => apart(angle, other) < LANDED_GAP - 1e-9)
      if (near === undefined) break
      angle = turnOf(near + LANDED_GAP)
    }
    placed.set(s.key, angle)
  }
  return placed
}

/** Where a satellite is drawn: its centre in field units, and its phase. */
export interface SatellitePlace {
  x: number
  y: number
  radius: number
  angle: number
  phase: OrbitPhase
}

/** A point at `radius` and `angle` (0 to the right, clockwise on screen) from `centre`, the field's centre unless given. */
export const polar = (radius: number, angle: number, centre: { x: number; y: number } = { x: CENTRE, y: CENTRE }): { x: number; y: number } => ({
  x: centre.x + radius * Math.cos(angle),
  y: centre.y + radius * Math.sin(angle),
})

/** The clocks and layout a satellite is placed by. */
export interface PlaceClock {
  /** Real time: moves decay and crashes. */
  now: number
  /** Animation time: moves satellites round their rings. */
  t: number
  /** The landing ring's slots (landedAngles). */
  landed: ReadonlyMap<string, number>
  /**
   * For a needs-you satellite, when it started waiting on the animation clock: `since` less however far animation time
   * lagged real time when the field first saw it wait (pauses and hidden spells put it behind). Defaults to `since`.
   */
  waitStart?: number | undefined
  /**
   * How far round its own orbit this satellite is turned from its key's start angle (orbitAnchor): set where its phase
   * last changed, so it carries on from there. Defaults to 0.
   */
  anchor?: number | undefined
}

/**
 * Where a satellite is. Working ones lap at their health's altitude, all at one pace, sinking as they go quiet; a
 * needs-you one leaves its lap from where it was circling when it started waiting and spirals in from HIGH_ORBIT, then
 * rests where it hit the core; a dormant one sits still at HIGH_ORBIT at its own angle, out of the core's way; a
 * struggling one sits still at LOW_ORBIT; landed ones hold their landing slot. Laps and the spiral run on animation
 * time, so with `t` held still the field stands still; the fall and the sinking run on real time, so decay and crashes
 * go on regardless.
 */
export function satellitePlace(s: Satellite, { now, t, landed, waitStart = s.since, anchor = 0 }: PlaceClock): SatellitePlace {
  const phase = orbitPhase(s, now)
  const base = startAngle(s.key) + anchor
  let radius: number
  let angle: number
  if (phase === OrbitPhase.Landed) {
    radius = LANDING_RADIUS
    angle = landed.get(s.key) ?? startAngle(s.key)
  } else if (phase === OrbitPhase.Dormant || phase === OrbitPhase.Struggling) {
    radius = altitude(health(s, now))
    angle = base
  } else if (phase === OrbitPhase.Working) {
    radius = altitude(health(s, now))
    angle = base + (TAU * t) / ORBIT_PERIOD
  } else {
    radius = decayRadius(timeInState(s, now))
    angle = base + (TAU * waitStart) / ORBIT_PERIOD + spiralAngle(Math.min(DECAY_MS, Math.max(0, t - waitStart)))
  }
  return { ...polar(radius, angle), radius, angle, phase }
}

/**
 * How long a satellite takes to move between orbits when its phase changes (a session landing, or going back to work),
 * for a move with no way round to go; each full lap clockwise it has to swing adds as long again.
 */
export const TRANSFER_MS = 1_800

/** Which way a satellite in transfer is going: out (a boost, burning to a higher orbit) or in (a descent). */
export enum Transfer {
  Boost = 'boost',
  Descent = 'descent',
}

/**
 * One satellite's move between orbits: where it was drawn when its phase changed and when (animation time), how fast it
 * was turning then (`spin`, radians per millisecond), where its new orbit had it then (`to`), and the clockwise turn
 * between the two (`turn`, the shorter way: a little behind when it speeds up into an orbit that moves on ahead).
 */
export interface TransferFrom {
  from: SatellitePlace
  spin: number
  to: SatellitePlace
  turn: number
  at: number
}

/** The angle from `a` to `b` going the shorter way, in (-π, π]. */
const shortTurn = (a: number, b: number): number => Math.PI - ((((Math.PI - (b - a)) % TAU) + TAU) % TAU)

/** How long a move takes: TRANSFER_MS, plus that again for each lap of its turn either way. */
export const transferMs = (move: Pick<TransferFrom, 'turn'>): number => TRANSFER_MS * (1 + Math.abs(move.turn) / TAU)

/**
 * How fast a satellite turns where its own clocks put it, in radians per millisecond: a working one laps once per
 * ORBIT_PERIOD, a falling one at Kepler's pace for its radius (spiralAngle's), and one parked (landed, dormant, struggling,
 * crashed) not at all.
 */
export function spinOf(place: Pick<SatellitePlace, 'phase' | 'radius'>): number {
  if (place.phase === OrbitPhase.Working) return TAU / ORBIT_PERIOD
  if (place.phase === OrbitPhase.Decaying) return (TAU / ORBIT_PERIOD) * (HIGH_ORBIT / Math.max(place.radius, SURFACE)) ** 1.5
  return 0
}

/** The two Hermite curves a move's angle follows, and their slopes, at `k` (0 to 1). */
const hermite = (k: number) => ({
  start: 2 * k ** 3 - 3 * k ** 2 + 1,
  slope: k ** 3 - 2 * k ** 2 + k,
  dStart: 6 * k ** 2 - 6 * k,
  dSlope: 3 * k ** 2 - 4 * k + 1,
})

/**
 * Where a satellite in transfer is drawn, `k` (0 to 1) of the way through `move` while its new orbit puts it at `live`
 * (which keeps moving): like a real orbital maneuver, it leaves at the speed it had (`move.spin`) and arrives at its new
 * orbit's speed (spinOf), its angle a Hermite curve between the two, always clockwise, while its radius eases from one
 * orbit to the other with no jolt at either end. The turn follows `live` as it moves on from `move.to`. It shows its new
 * phase from the start.
 */
export function transferPlace(move: TransferFrom, live: SatellitePlace, k: number): SatellitePlace {
  const ease = k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2
  const h = hermite(k)
  const follow = move.turn + shortTurn(move.to.angle, live.angle)
  const angle = move.from.angle + follow - move.turn * h.start + transferMs(move) * (move.spin - spinOf(live)) * h.slope
  const radius = move.from.radius + (live.radius - move.from.radius) * ease
  return { ...polar(radius, angle), radius, angle, phase: live.phase }
}

/** How fast a satellite in transfer is turning, `k` of the way through `move` toward `live`: where a new move starts from. */
const transferSpin = (move: TransferFrom, live: SatellitePlace, k: number): number => {
  const h = hermite(k)
  return spinOf(live) + (-move.turn * h.dStart) / transferMs(move) + (move.spin - spinOf(live)) * h.dSlope
}

/**
 * How far round a satellite should find its new spot when its phase changes, from where it is: where its own motion
 * carries it while it eases from the speed it has (`spin`) to its new orbit's (`to`, spinOf) over TRANSFER_MS, measured
 * against that new orbit's own motion. One slowing to park lands a little ahead; one speeding up joins a little behind
 * where its orbit had it, and catches up; one keeping its speed carries straight on. Never a lap round to a spot fixed
 * elsewhere.
 */
export const transferLead = (spin: number, to: Pick<SatellitePlace, 'phase' | 'radius'>): number => ((spin - spinOf(to)) * TRANSFER_MS) / 2

/** How fast the satellite last drawn at `last` is turning at animation time `t`: its move's speed while it is in one. */
export function spinNow(key: string, last: SatellitePlace, transfers: ReadonlyMap<string, TransferFrom>, t: number): number {
  const move = transfers.get(key)
  return move ? transferSpin(move, last, Math.min(1, Math.max(0, (t - move.at) / transferMs(move)))) : spinOf(last)
}

/**
 * A satellite's orbit anchor (PlaceClock's) once its phase has changed from where it was last drawn (`last`, turning at
 * `spin`) to `live` (placed with `anchor`), given where the others are drawn (`others`): turned so its new orbit has it
 * at its transferLead from where it was, or the first spot clockwise from there clear of the others at its height,
 * which may be a longer swing (a faster one) but never a lap. With nowhere clear on its ring, its lead it is.
 */
export function orbitAnchor(last: SatellitePlace, live: SatellitePlace, anchor: number, spin: number, others: readonly SatellitePlace[] = []): number {
  const gap = gapAt(live.radius)
  const near = others.filter((o) => o.phase !== OrbitPhase.Landed && Math.abs(o.radius - live.radius) < 2 * SATELLITE_RADIUS)
  const clear = (angle: number) => near.every((o) => apart(angle, o.angle) >= gap - 1e-9)
  const lead = last.angle + transferLead(spin, live)
  let target = lead
  for (let swing = 0; swing < TAU - gap; swing += gap / 4) {
    if (clear(lead + swing)) {
      target = lead + swing
      break
    }
  }
  return turnOf(anchor + target - live.angle)
}

/** Phases a satellite arrives in by its own motion: a crash is the fall itself, never a transfer to it. */
const NO_TRANSFER = new Set([OrbitPhase.Crashing, OrbitPhase.Crashed])

/** How much of its move a satellite in transfer trails behind it (its wake), and in how many points. */
const WAKE = 0.16
const WAKE_POINTS = 6

/** The first and last part of a move, where it burns (to leave its orbit, then to settle into the new one); between, it coasts. */
const BURN = 0.22

/**
 * Where satellite `key` is drawn as its phase changes: its last drawn place (`last`) carried clockwise to `live` over
 * transferMs of animation time `t` (transferPlace), starting the moment the phase differs from the last drawn one (a
 * change mid-transfer starts again from where it is, at the speed it has there). `transfers` is the field's, updated
 * here; while it moves, `transfer` says which way it is going, `burn` whether it is burning or coasting, and `wake` is
 * the path it just came along, oldest first.
 */
export function transferring(
  key: string,
  live: SatellitePlace,
  last: SatellitePlace | undefined,
  transfers: Map<string, TransferFrom>,
  t: number,
): { place: SatellitePlace; transfer: Transfer | null; burn: boolean; wake: { x: number; y: number }[] } {
  if (last && last.phase !== live.phase && !NO_TRANSFER.has(live.phase)) {
    const spin = spinNow(key, last, transfers, t)
    transfers.set(key, { from: last, spin, to: live, turn: shortTurn(last.angle, live.angle), at: t })
  }
  const move = transfers.get(key)
  if (!move) return { place: live, transfer: null, burn: false, wake: [] }
  const k = (t - move.at) / transferMs(move)
  if (k >= 1 || NO_TRANSFER.has(live.phase)) {
    transfers.delete(key)
    return { place: live, transfer: null, burn: false, wake: [] }
  }
  const at = Math.max(0, k)
  return {
    place: transferPlace(move, live, at),
    transfer: live.radius >= move.from.radius ? Transfer.Boost : Transfer.Descent,
    burn: k < BURN || k > 1 - BURN,
    wake: Array.from({ length: WAKE_POINTS }, (_, i) => transferPlace(move, live, Math.max(0, at - WAKE * (1 - i / (WAKE_POINTS - 1))))),
  }
}

/** How far a moon circles from its satellite's centre, in field units: clear of its button and its save arc. */
export const MOON_ORBIT = SATELLITE_RADIUS + 10
/** A moon's own radius. */
export const MOON_RADIUS = 3
/** The most moons drawn round one satellite; past it the rest are a count beside it (moonOverflow). */
export const MAX_MOONS = 5
/** One lap of a moon round its satellite. */
const MOON_PERIOD = 7_000

/**
 * Where a satellite's first `count` moons are drawn round its centre (`at`), and at what angle from it: spread evenly
 * from the satellite's own angle, so none covers another, and turning together on animation time while `moving` (still
 * otherwise).
 */
export function moonPlaces(key: string, at: { x: number; y: number }, count: number, t: number, moving: boolean): { x: number; y: number; angle: number }[] {
  const shown = Math.min(count, MAX_MOONS)
  const turn = startAngle(`moons:${key}`) + (moving ? (TAU * t) / MOON_PERIOD : 0)
  return Array.from({ length: shown }, (_, i) => {
    const angle = turn + (TAU * i) / shown
    return { ...polar(MOON_ORBIT, angle, at), angle }
  })
}

/** How many of `count` moons are not drawn (MAX_MOONS shown): the count beside the satellite, 0 when all are drawn. */
export const moonOverflow = (count: number): number => Math.max(0, count - MAX_MOONS)
