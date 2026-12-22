import { isRestored } from '../data/cache'
import type { ProjectsModel } from '../view/state'
import type { ProjectsApi } from './reader'

// Orbit checks each clickable label against the connector result for this account.
export function publishLabels(api: ProjectsApi, model: ProjectsModel, sessionRef?: string) {
  let last = ''
  let stopped = false
  let pending = Promise.resolve()
  function update() {
    const state = model.getSnapshot()
    if (stopped || document.hidden || state.denied || !state.homeCatalog) return
    const labels = [...state.placement.byRoot].flatMap(([ref, {issue, projectId}]) => {
      if (sessionRef && ref !== sessionRef) return []
      if (issue) {
        const {key, url, status} = issue
        return [{ref, text:key, ...(url && !isRestored(issue) && {reference:{key, url, status, collapseLeadingKey:true}})}]
      }
      const name = state.homeCatalog?.projects.find(project => project.id === projectId)?.name
      return name ? [{ref, text:name.replace(/[<>\p{Cc}\p{Cf}]/gu, '').slice(0,80).trim()}] : []
    }).filter(label => label.text)
    const key = JSON.stringify(labels)
    if (key === last) return
    last = key
    pending = pending.then(async () => {
      if (stopped || key !== last) return
      if (document.hidden) last = ''
      else await api.call('labels', {labels})
    }).catch(() => { if (key === last) last = '' })
  }
  // Renew unchanged publications before the host expires their short-lived references.
  let renew: ReturnType<typeof setInterval> | undefined
  function visibility() {
    clearInterval(renew)
    if (!document.hidden) {
      renew = setInterval(() => { last = ''; update() }, 240_000)
      update()
    } else last = ''
  }
  document.addEventListener('visibilitychange', visibility)
  const unsubscribe = model.subscribe(update)
  visibility()
  return {
    async flush() {
      await pending
      // A transient failure resets the sent key. Retry before leaving Home.
      if (!last && !stopped && model.getSnapshot().homeCatalog) {
        update()
        await pending
        if (!last && !stopped) throw new Error('Could not update Home.')
      }
    },
    dispose() {
      document.removeEventListener('visibilitychange', visibility)
      stopped = true
      clearInterval(renew)
      unsubscribe()
    },
  }
}
