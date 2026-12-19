import { projectContext, issueContext } from './context'
import { validateRequest } from '../data/profile'
import type { Reader } from '../data/reader'
import { isUuid } from '../data/parse'
import type { Identity } from '../data/types'
import { sameIdentity } from '../links/types'
import type { Target } from '../view/state'
import type { ProjectsApi } from './reader'

// Only the trusted composer can send. The plugin prepares reference text.
// Never pass instructions from a card, and never retry an uncertain request.
export function trustedComposer(api: ProjectsApi, identity: Identity, flush: () => Promise<void>) {
  let opening = false
  return async ({ account, projectId, issueId }: Target) => {
    if (!sameIdentity(identity, account) || !isUuid(projectId) || (issueId !== undefined && !isUuid(issueId))) {
      throw new Error('The selected target is unavailable.')
    }
    if (opening) return
    opening = true
    try {
      await api.call('beginContext')
      await flush()
      const signal = AbortSignal.timeout(90_000)
      const reader: Reader = {identity, read(request) {
        signal.throwIfAborted()
        return api.call('contextRead', validateRequest(request))
      }}
      const proposal = issueId
        ? await issueContext(reader, projectId, issueId, signal)
        : await projectContext(reader, projectId, signal)
      await api.call('compose', proposal)
    } finally {
      opening = false
    }
  }
}
