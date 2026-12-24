import { CircleDot, Flame, LoaderCircle, Moon, TriangleAlert, type LucideIcon } from 'lucide-react'
import { formatDate, formatTime, plural } from '../game/format'
import { OrbitPhase, quietFor, saveLeft } from '../game/orbit'
import { localDay } from '../game/score'
import { MoonKind, SatelliteState, type Moon as SatelliteMoon, type Satellite } from '../game/types'

const MINUTE_MS = 60_000
const DAY_MS = 24 * 60 * MINUTE_MS

/** Each phase's shape, after Orbit's board: the shape carries the state, the hue backs it up. */
export const PHASE_ICON: Record<OrbitPhase, LucideIcon> = {
  working: LoaderCircle,
  decaying: TriangleAlert,
  crashing: Flame,
  crashed: Flame,
  dormant: Moon,
  landed: CircleDot,
}

/** When a dormant wait began, as a person says it: "9:05 AM" today, "yesterday at 4:12 PM", else "Dec 10 at 4:12 PM". */
function sinceWords(since: number, now: number): string {
  const time = formatTime(since)
  const day = localDay(since)
  if (day === localDay(now)) return time
  if (day === localDay(now - DAY_MS)) return `yesterday at ${time}`
  return `${formatDate(since)} at ${time}`
}

/** How long a window has left, short: "40s" under a minute, else whole minutes up ("3m"). */
const leftWords = (ms: number): string => (ms < MINUTE_MS ? `${Math.ceil(ms / 1000)}s` : `${Math.ceil(ms / MINUTE_MS)}m`)

/** A satellite's state in words, as its button and its row say it. */
export function phaseWords(s: Satellite, phase: OrbitPhase, now: number): string {
  if (phase === OrbitPhase.Landed) return 'Landed, new output'
  if (phase === OrbitPhase.Working) {
    const working = s.background ? 'Working in background' : 'Working'
    const quiet = quietFor(s, now)
    return quiet > 0 ? `${working}, quiet for ${leftWords(quiet)}` : working
  }
  if (phase === OrbitPhase.Dormant) return `Dormant: waiting since ${sinceWords(s.since, now)}`
  const ask = s.reason ? `Needs you: ${s.reason}` : 'Needs you'
  if (phase === OrbitPhase.Decaying) return saveLeft(s, now) > 0 ? `${ask}, answer now for a save` : ask
  return `Crashed. ${ask}`
}

/**
 * A satellite's moons in words: how many side sessions and subagents it has, and which side sessions wait on you
 * ("2 side sessions, 1 waiting on you: Fix the flaky test · 3 subagents"). Empty with no moons.
 */
export function moonWords(moons: readonly SatelliteMoon[]): string {
  const sides = moons.filter((m) => m.kind === MoonKind.Side)
  const waiting = sides.filter((m) => m.state === SatelliteState.NeedsYou)
  const subagents = moons.filter((m) => m.kind === MoonKind.Subagent).length
  return [
    sides.length > 0 ? `${plural(sides.length, 'side session', 'side sessions')}${waiting.length > 0 ? `, ${waiting.length} waiting on you: ${waiting.map((m) => m.title).join(', ')}` : ''}` : '',
    subagents > 0 ? plural(subagents, 'subagent', 'subagents') : '',
  ]
    .filter(Boolean)
    .join(' · ')
}
