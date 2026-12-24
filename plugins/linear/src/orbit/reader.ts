import type { Connection as GuestConnection, ProjectsApi } from '../../sdk/orbit-projects-v0.0.2'
import { isRecord, isUuid } from '../data/parse'
import { validateRequest } from '../data/profile'
import { LinearReadError, type Reader } from '../data/reader'
import type { Identity } from '../data/types'
import type { LinkBook, Snapshot } from '../links/types'

export type Connection = {
  identity: Identity
  sessions: Snapshot
  sessionRef?: string
  returnKey?: string
  book: LinkBook
  viewCache?: unknown
  preferences?: unknown
  anchor?: unknown
  revision: number
}
export type { ProjectsApi }

// Orbit binds every request (including continuations) to this view's verified
// account. A revocation also invalidates concurrent replies in the guest.
export async function connectReader(api: ProjectsApi, revoke: () => void, signal: AbortSignal) {
  const answer = await api.call('connect')
  signal.throwIfAborted()
  const connection = answer as Connection & Pick<GuestConnection, 'provider' | 'capabilities'>
  const identity = connection?.identity
  const provider = connection?.provider
  if (!isRecord(identity) || !isUuid(identity.workspaceId) || !isUuid(identity.userId)
    || (identity.workspaceSlug !== null
      && (typeof identity.workspaceSlug !== 'string' || !/^[a-z0-9_-]+$/i.test(identity.workspaceSlug)))
    || (provider !== 'codex' && provider !== 'claude')) {
    throw new LinearReadError('denied', 'Could not verify the Linear account.')
  }

  let denied = false
  function check() {
    signal.throwIfAborted()
    if (denied) throw new LinearReadError('denied', 'Linear access is unavailable.')
  }
  const channel: ProjectsApi = {
    async call(...args) {
      check()
      try {
        const result = await api.call(...args)
        check()
        return result
      } catch (error) {
        signal.throwIfAborted()
        if (!denied && /denied|accountChanged|revoked/i.test(String(error))) {
          denied = true
          revoke()
        }
        check()
        if (/missing/i.test(String(error))) throw new LinearReadError('missing', 'Linear item unavailable.')
        if (/conflict/i.test(String(error))) throw Object.assign(new Error('The links changed.'), { code: 'conflict' })
        throw new LinearReadError('transient', 'Orbit could not complete this request.')
      }
    },
  }
  // Exact reads fan out across all linked issues. Reserve capacity for saves,
  // card snapshots and user actions even when reopening a large stack.
  const queue: Array<() => void> = []
  let available = 4
  const reader: Reader = {
    identity: Object.freeze({...identity}),
    async read(request, signal) {
      signal.throwIfAborted()
      const safe = validateRequest(request)
      if (available > 0) available--
      else await new Promise<void>(resolve => queue.push(resolve))
      try {
        signal.throwIfAborted()
        const result = await channel.call('read', safe)
        signal.throwIfAborted()
        return result
      } finally {
        const next = queue.shift()
        if (next) next()
        else available++
      }
    },
  }
  const canChange = Array.isArray(connection.capabilities) && connection.capabilities.includes('connections.change')
  const canCache = Array.isArray(connection.capabilities) && connection.capabilities.includes('view.cache')
  const canWatch = Array.isArray(connection.capabilities) && connection.capabilities.includes('sessions.changes')
  return { connection, channel, reader, provider, canChange, canCache, canWatch }
}
