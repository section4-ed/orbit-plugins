import { isRecord } from '../data/parse'
import type { Snapshot, Family } from '../links/types'
import { sameIdentity } from '../links/types'
import type { ProjectsModel } from '../view/state'
import type { Connection, ProjectsApi } from './reader'

function snapshot(value: unknown): Snapshot {
  if (!isRecord(value) || !Number.isSafeInteger(value.revision) || !Array.isArray(value.families))
    throw new Error('Invalid session snapshot.')
  return value as Snapshot
}

function applyChanges(before: Snapshot, reply: unknown): Snapshot {
  if (!isRecord(reply)) throw new Error('Invalid session update.')
  if ('reset' in reply) return snapshot(reply.reset)
  if (!Array.isArray(reply.changed) || !Number.isSafeInteger(reply.revision) || !isRecord(reply.identity))
    throw new Error('Invalid session changes.')
  const { identity, revision, changed, order } = reply as {
    identity: Connection['identity']; revision: number; changed: Family[]; order?: string[]
  }
  if (!changed.length && !order) return { ...before, identity, revision }
  const byRoot = new Map(before.families.map(family => [family.root, family]))
  for (const family of changed) byRoot.set(family.root, family)
  const families = order ? order.map(root => {
    const family = byRoot.get(root)
    if (!family) throw new Error('Missing session family.')
    return family
  }) : before.families.map(family => byRoot.get(family.root)!)
  return { identity, revision, families }
}

// A wake contains no cards. Fetch only while visible, with one read and one wait at most.
export function watchCards(api: ProjectsApi, initial: Connection, model: ProjectsModel, revoke: () => void, live = false) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let pending: Promise<void> | undefined
  let waiting = false
  let stopped = false
  let sessions = initial.sessions
  function schedule(ms: number) {
    clearTimeout(timer)
    if (!stopped && !document.hidden) timer = setTimeout(refresh, ms)
  }
  async function listen() {
    if (waiting || stopped || document.hidden) return
    if (!live) return schedule(1500)
    waiting = true
    try {
      await api.call('waitCards')
      schedule(100)
    } catch {
      schedule(1500)
    } finally {
      waiting = false
    }
  }
  async function read() {
    const reply = live ? await api.call('cardChanges', { revision: sessions.revision }) : await api.call('snapshot')
    if (stopped || document.hidden) return
    const next = live ? applyChanges(sessions, reply) : snapshot(reply)
    if ((live && !next.identity) || (next.identity && !sameIdentity(next.identity, initial.identity))) {
      stopped = true
      revoke()
      return
    }
    if (next.revision !== sessions.revision) {
      model.setSessions(next)
      sessions = next
    }
  }
  function refresh(): Promise<void> {
    clearTimeout(timer)
    if (stopped || document.hidden) return Promise.resolve()
    return pending ??= read().then(() => {
      pending = undefined
      void listen()
    }, () => {
      pending = undefined
      schedule(1500)
    })
  }
  document.addEventListener('visibilitychange', refresh)
  void listen()
  return {
    refresh,
    dispose() {
      stopped = true
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', refresh)
    },
  }
}
