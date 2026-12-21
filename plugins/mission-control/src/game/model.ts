import { DORMANT_AFTER_MS } from './score'
import { MoonKind, SatelliteState, type Moon, type Satellite } from './types'

/**
 * Orbit's session cards as satellites. A card reply crosses a process boundary and Orbit documents only its minimum
 * shape, so every field is checked here and anything unexpected is left out rather than trusted.
 */

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const text = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined)
const time = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && Number.isFinite(Date.parse(v)) ? Date.parse(v) : undefined)

/** Background job kinds that are agents at work (a shell or a scheduled loop is not). */
const AGENT_JOBS = new Set(['agent', 'workflow'])

interface Member {
  ref: string
  title: string
  provider: string
  activity: string
  jobs: { name: string; kind: string }[]
}

function member(v: unknown): Member | null {
  if (!isRecord(v)) return null
  const ref = text(v.ref)
  if (!ref) return null
  const jobs = Array.isArray(v.jobs) ? v.jobs.flatMap((j) => (isRecord(j) && text(j.kind) ? [{ name: text(j.name) ?? '', kind: text(j.kind)! }] : [])) : []
  return { ref, title: text(v.title)?.trim() || 'Untitled session', provider: text(v.provider) ?? 'claude', activity: text(v.activity) ?? 'idle', jobs }
}

/** A card's moons: side sessions working or waiting on you (waiting first), then the agents its sessions run. */
function moons(members: readonly Member[]): Moon[] {
  const sides = members.slice(1).flatMap((m): Moon[] => {
    const state = m.activity === 'waiting' ? SatelliteState.NeedsYou : m.activity === 'working' ? SatelliteState.Working : null
    return state ? [{ key: m.ref, kind: MoonKind.Side, title: m.title.split('\n')[0]!.trim() || 'Side session', state }] : []
  })
  const agents = members.flatMap((m) =>
    m.jobs.filter((j) => AGENT_JOBS.has(j.kind)).map((j, i): Moon => ({ key: `${m.ref}:job:${i}`, kind: MoonKind.Subagent, title: j.name.trim() || 'Subagent', state: SatelliteState.Working })),
  )
  const all = [...sides, ...agents]
  return [...all.filter((m) => m.state === SatelliteState.NeedsYou), ...all.filter((m) => m.state === SatelliteState.Working)]
}

/**
 * One card family as a satellite at `now`, or null when it is not in flight: working, waiting on you, or done with
 * output you have not seen (landed). Idle and earlier sessions stay on the ground.
 */
export function satelliteOf(family: unknown, now: number): Satellite | null {
  if (!isRecord(family)) return null
  const key = text(family.root)
  const members = Array.isArray(family.members) ? family.members.flatMap((m) => member(m) ?? []) : []
  const own = members[0]
  if (!key || !own) return null
  const activity = text(family.activity)
  const state =
    activity === 'waiting' ? SatelliteState.NeedsYou
    : activity === 'working' ? SatelliteState.Working
    : family.done === true && family.unread === true ? SatelliteState.Landed
    : null
  if (!state) return null
  const since = time(family.activeAt) ?? now
  // A click on a waiting satellite opens the session that asked, as Orbit's own field does.
  const asking = state === SatelliteState.NeedsYou ? members.find((m) => m.activity === 'waiting') : undefined
  const cost = isRecord(family.cost) && typeof family.cost.usd === 'number' && Number.isFinite(family.cost.usd)
    ? { usd: family.cost.usd, partial: family.cost.partial === true } : undefined
  const reason = text(family.waitingLabel)
  const step = text(family.stepLine)
  return {
    key,
    ref: asking?.ref ?? key,
    title: own.title.split('\n')[0]!.trim() || 'Untitled session',
    provider: own.provider,
    state,
    since,
    background: family.background === true,
    dormant: state === SatelliteState.NeedsYou && now - since >= DORMANT_AFTER_MS,
    moons: moons(members),
    ...(reason && { reason }),
    ...(step && state === SatelliteState.Working && { step }),
    ...(cost && { cost }),
  }
}

/** A snapshot reply's families as satellites, or null when the reply is not a snapshot. */
export function satellitesOf(snapshot: unknown, now: number): { revision: number; satellites: Satellite[] } | null {
  if (!isRecord(snapshot) || !Array.isArray(snapshot.families) || typeof snapshot.revision !== 'number') return null
  return { revision: snapshot.revision, satellites: snapshot.families.flatMap((f) => satelliteOf(f, now) ?? []) }
}
