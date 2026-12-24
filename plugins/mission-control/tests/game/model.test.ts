import { describe, expect, it } from 'vitest'
import { satelliteOf, satellitesOf } from '../../src/game/model'
import { MoonKind, SatelliteState } from '../../src/game/types'

const NOW = Date.parse('2026-12-21T15:00:00Z')
const member = (ref: string, activity: string, over: Record<string, unknown> = {}) => ({ ref, title: `Session ${ref}`, provider: 'claude', activity, jobs: [], ...over })
const family = (activity: string, over: Record<string, unknown> = {}) => ({
  root: 'r',
  openTarget: 'r',
  members: [member('r', activity)],
  activity,
  activeAt: NOW - 60_000,
  done: false,
  unread: false,
  background: false,
  ...over,
})

describe('satelliteOf', () => {
  it('flies working and waiting cards, and done ones with unseen output; leaves idle and seen ones on the ground', () => {
    expect(satelliteOf(family('working'), NOW)?.state).toBe(SatelliteState.Working)
    expect(satelliteOf(family('waiting'), NOW)?.state).toBe(SatelliteState.NeedsYou)
    expect(satelliteOf(family('idle', { done: true, unread: true }), NOW)?.state).toBe(SatelliteState.Landed)
    expect(satelliteOf(family('idle', { done: true }), NOW)).toBeNull()
    expect(satelliteOf(family('earlier'), NOW)).toBeNull()
  })

  it('opens at Orbit’s open target, and reads why, the step, cost and its first title line', () => {
    const s = satelliteOf(
      family('waiting', {
        members: [member('r', 'working', { title: 'Fix the build\nand more' }), member('side', 'waiting')],
        openTarget: 'side',
        waitingLabel: 'Approval',
        cost: { usd: 2.5, partial: true },
      }),
      NOW,
    )
    expect(s).toMatchObject({ key: 'r', ref: 'side', title: 'Fix the build', reason: 'Approval', since: NOW - 60_000, cost: { usd: 2.5, partial: true } })
    expect(satelliteOf(family('working', { stepLine: 'Run tests' }), NOW)?.step).toBe('Run tests')
  })

  it('gives side sessions and agent jobs as moons, waiting ones first, and leaves shells out', () => {
    const s = satelliteOf(
      family('working', {
        members: [
          member('r', 'working', { jobs: [{ name: 'Explore', kind: 'agent' }, { name: 'dev server', kind: 'shell' }] }),
          member('a', 'working'),
          member('b', 'waiting'),
          member('c', 'idle'),
        ],
      }),
      NOW,
    )
    expect(s?.moons.map((m) => [m.kind, m.state])).toEqual([
      [MoonKind.Side, SatelliteState.NeedsYou],
      [MoonKind.Side, SatelliteState.Working],
      [MoonKind.Subagent, SatelliteState.Working],
    ])
  })

  it('opens at the root when Orbit names no open target', () => {
    expect(satelliteOf(family('working', { openTarget: undefined }), NOW)?.ref).toBe('r')
  })

  it('leaves out what does not fit: no root, no members, a cost that is not a number', () => {
    expect(satelliteOf({ members: [member('r', 'working')], activity: 'working' }, NOW)).toBeNull()
    expect(satelliteOf(family('working', { members: [] }), NOW)).toBeNull()
    expect(satelliteOf(family('working', { cost: { usd: 'lots' } }), NOW)?.cost).toBeUndefined()
  })
})

describe('satellitesOf', () => {
  it('reads a snapshot, and nothing that is not one', () => {
    expect(satellitesOf({ revision: 3, families: [family('working'), family('idle'), 'junk'] }, NOW)).toMatchObject({ revision: 3, satellites: [{ key: 'r' }] })
    expect(satellitesOf({ families: [] }, NOW)).toBeNull()
    expect(satellitesOf(null, NOW)).toBeNull()
  })
})
