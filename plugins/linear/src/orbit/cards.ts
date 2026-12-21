import type { Snapshot } from '../links/types'
import { sameIdentity } from '../links/types'
import type { ProjectsModel } from '../view/state'
import type { Connection, ProjectsApi } from './reader'

// Full local snapshots recover missed events, including while the Linear tab is hidden.
// There is never more than one IPC request outstanding.
export function watchCards(api: ProjectsApi, initial: Connection, model: ProjectsModel, revoke: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let pending = false
  let stopped = false
  async function refresh() {
    clearTimeout(timer)
    if (pending || stopped || document.hidden) return
    pending = true
    try {
      const next = await api.call('snapshot') as Snapshot
      if (stopped || document.hidden) return
      if (next.identity && !sameIdentity(next.identity, initial.identity)) {
        stopped = true
        revoke()
        return
      }
      if (next.revision !== model.getSnapshot().sessions.revision) model.setSessions(next)
    } catch {
      // The channel revokes access on denial. A transient failure can retry.
    } finally {
      pending = false
      if (!stopped && !document.hidden) timer = setTimeout(refresh, 1500)
    }
  }
  document.addEventListener('visibilitychange', refresh)
  if (!document.hidden) timer = setTimeout(refresh, 1500)
  return {
    refresh,
    dispose() {
      stopped = true
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', refresh)
    },
  }
}
