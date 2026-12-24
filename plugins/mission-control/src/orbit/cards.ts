import type { Identity, ProjectsApi } from '../../sdk/orbit-projects-v0.0.2'
import { isAccessEnded } from './access'

/** How often the cards are read while the view shows. */
export const POLL_MS = 1_500

const sameIdentity = (a: unknown, b: Identity): boolean => {
  const x = a as Partial<Identity> | null
  return !!x && x.workspaceId === b.workspaceId && x.userId === b.userId
}

/**
 * Reads Orbit's session cards every POLL_MS while the view shows (and at once when it shows again), never with more than
 * one request out, and hands each new revision to `receive`. A reply for another account ends access (`revoke`); any
 * other failure tries again on the next tick.
 */
export function watchCards(api: ProjectsApi, identity: Identity, revision: number, receive: (snapshot: unknown) => void, revoke: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let pending = false
  let stopped = false
  let seen = revision
  async function refresh() {
    clearTimeout(timer)
    if (pending || stopped || document.hidden) return
    pending = true
    try {
      const next = (await api.call('snapshot')) as { identity?: unknown; revision?: unknown } | null
      if (stopped) return
      if (next && next.identity !== undefined && !sameIdentity(next.identity, identity)) {
        stopped = true
        revoke()
        return
      }
      if (next && typeof next.revision === 'number' && next.revision !== seen) {
        seen = next.revision
        receive(next)
      }
    } catch (error) {
      if (isAccessEnded(error)) {
        stopped = true
        revoke()
      }
    } finally {
      pending = false
      if (!stopped && !document.hidden) timer = setTimeout(refresh, POLL_MS)
    }
  }
  const onVisibility = () => void refresh()
  document.addEventListener('visibilitychange', onVisibility)
  if (!document.hidden) timer = setTimeout(refresh, POLL_MS)
  return () => {
    stopped = true
    clearTimeout(timer)
    document.removeEventListener('visibilitychange', onVisibility)
  }
}
