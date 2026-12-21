import { SatelliteState, type Satellite } from './types'

/**
 * Mission Control's scoring, for the time this tab watched the field:
 *
 * - Points: agent-minutes times the concurrency multiplier, 1 + MULTIPLIER_STEP per session working beyond the first,
 *   capped at MULTIPLIER_CAP.
 * - Waiting on you: past WAIT_GRACE_MS, each minute a session waits costs WAIT_COST_PER_MINUTE.
 * - Crash: a wait that reaches CRASH_AFTER_MS breaks the combo: the multiplier is 1 until that session is answered.
 * - Dormant: a wait that reaches DORMANT_AFTER_MS costs nothing and breaks no combo from then on.
 * - Save: a wait answered within SAVE_WINDOW_MS earns SAVE_POINTS.
 *
 * A plugin sees sessions only while its tab is open, so time between two looks more than WATCH_GAP_MS apart scores
 * nothing: points are what the tab watched, never a guess at what it missed.
 */

const MINUTE_MS = 60_000

export const MULTIPLIER_STEP = 0.2
export const MULTIPLIER_CAP = 2
export const WAIT_GRACE_MS = 2 * MINUTE_MS
export const WAIT_COST_PER_MINUTE = 1
export const CRASH_AFTER_MS = 10 * MINUTE_MS
export const DORMANT_AFTER_MS = 3 * 60 * MINUTE_MS
export const SAVE_WINDOW_MS = WAIT_GRACE_MS
export const SAVE_POINTS = 5
/** The longest gap between two looks that still counts as watched time (the tab polls every 1.5 s while visible). */
export const WATCH_GAP_MS = 15_000
/** The daily goal until you set one: about an hour of three sessions working at once. */
export const DEFAULT_GOAL = 250

/** The points multiplier with `working` sessions at once, and 1 while a wait has crashed. */
export function multiplier(working: number, crashed = false): number {
  if (crashed) return 1
  // Rounded to the step, so 1 + 2 * 0.2 reads 1.4 and not 1.4000000000000001.
  return Math.min(MULTIPLIER_CAP, Math.round((1 + MULTIPLIER_STEP * Math.max(0, working - 1)) * 10) / 10)
}

/** Whether a wait of `waitMs` has crashed (and is not yet dormant). */
export const crashed = (waitMs: number): boolean => waitMs >= CRASH_AFTER_MS && !dormant(waitMs)

/** Whether a wait of `waitMs` has gone dormant. */
export const dormant = (waitMs: number): boolean => waitMs >= DORMANT_AFTER_MS

export type Phased = Pick<Satellite, 'state' | 'since'>

/** Whether a needs-you satellite's wait has reached DORMANT_AFTER_MS at `now`. */
export const isDormant = (s: Phased, now: number): boolean => s.state === SatelliteState.NeedsYou && dormant(Math.max(0, now - s.since))

/** Whether a satellite is waiting on you and still counts: needs-you and not dormant. */
export const isLiveWait = (s: Phased, now: number): boolean => s.state === SatelliteState.NeedsYou && !isDormant(s, now)

/** The field at `now` as scoring reads it: the live waits, how many sessions work, whether a live wait has crashed, and the multiplier that makes. */
export interface FieldStatus<S extends Phased = Phased> {
  live: S[]
  working: number
  crashed: boolean
  multiplier: number
}

export function fieldStatus<S extends Phased>(sats: readonly S[], now: number): FieldStatus<S> {
  const live = sats.filter((s) => isLiveWait(s, now))
  const working = sats.filter((s) => s.state === SatelliteState.Working).length
  const anyCrash = live.some((s) => crashed(now - s.since))
  return { live, working, crashed: anyCrash, multiplier: multiplier(working, anyCrash) }
}

/** One session's wait on you, as far as the tab has watched it. */
export interface Wait {
  key: string
  since: number
}

/**
 * Today's play, kept in the plugin's saved preferences: the day it is (local YYYY-MM-DD), the points played so far
 * (fractional, so many short looks add up), the saves, the waits under way at the last look, and when that was.
 */
export interface DayLedger {
  day: string
  played: number
  saves: number
  waits: Wait[]
  last: number
}

/** A local day, YYYY-MM-DD. */
export function localDay(at: number): string {
  const d = new Date(at)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** A day's whole points: what it played, plus SAVE_POINTS a save. */
export const dayPoints = (ledger: Pick<DayLedger, 'played' | 'saves'>): number => Math.floor(ledger.played) + ledger.saves * SAVE_POINTS

export const freshDay = (now: number): DayLedger => ({ day: localDay(now), played: 0, saves: 0, waits: [], last: now })

/**
 * The ledger `step` builds on at `now`: `ledger` while it is still today, else a fresh day. A clock that stepped back
 * keeps the day and looks again from `now`, so the step scores nothing rather than starting the day over.
 */
export function dayAt(ledger: DayLedger, now: number): DayLedger {
  if (ledger.day !== localDay(now)) return freshDay(now)
  return now >= ledger.last ? ledger : { ...ledger, last: now }
}

/**
 * The waits under way at `day`'s last look that `sats` at `now` show answered in time: saves. A wait ends when its
 * session stops waiting: back at work, landed, or off the field (idle after the answer). A card's wait start is its
 * newest activity, which can move while it still waits, so a session still waiting has not ended one.
 */
export function savedBetween(day: DayLedger, sats: readonly (Phased & { key: string })[], now: number): Wait[] {
  const waitingNow = new Set(sats.filter((s) => s.state === SatelliteState.NeedsYou).map((s) => s.key))
  return day.waits.filter((w) => !waitingNow.has(w.key) && now - w.since <= SAVE_WINDOW_MS)
}

/**
 * The ledger after one more look at the field at `now`. A new local day starts a fresh ledger (the caller keeps the
 * best). Between the last look and this one, if they are close enough to count as watched (WATCH_GAP_MS), each working
 * session scores its minutes times the multiplier for that many at once (1 while a live wait has crashed), and each
 * live wait costs its minutes past the grace. Played points never go below zero. A wait seen at the last look whose
 * session no longer waits has ended: within SAVE_WINDOW_MS of its start, it is a save.
 */
export function step(ledger: DayLedger, sats: readonly (Phased & { key: string })[], now: number): DayLedger {
  const day = dayAt(ledger, now)
  const watched = now - day.last <= WATCH_GAP_MS ? now - day.last : 0
  const { live, working, multiplier: times } = fieldStatus(sats, now)
  let played = day.played
  if (watched > 0) {
    played += (watched / MINUTE_MS) * working * times
    for (const s of live) {
      const billedFrom = Math.max(day.last, s.since + WAIT_GRACE_MS)
      if (now > billedFrom) played -= ((now - billedFrom) / MINUTE_MS) * WAIT_COST_PER_MINUTE
    }
  }
  const saves = day.saves + savedBetween(day, sats, now).length
  return { day: day.day, played: Math.max(0, played), saves, waits: live.map((s) => ({ key: s.key, since: s.since })), last: now }
}
