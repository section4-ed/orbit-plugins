import type { LinkBook } from '../links/types'
import { defaults } from '../view/preferences'
import type { Services } from '../view/state'
import type { Connection, ProjectsApi } from './reader'
import { reconcile } from './sync'

export function createRecords(api: ProjectsApi, initial: Connection, failed: (error: unknown) => void) {
  let { revision, preferences, anchor } = initial
  let book = reconcile(initial.identity, initial.sessions, initial.book)
  let pending: Promise<void> | null = null
  let dirty = false
  let stopped = false
  let paused = false

  async function write() {
    try {
      while (dirty && !stopped) {
        dirty = false
        const next = await api.call('save', {revision, book, preferences, anchor})
        if (typeof next !== 'number' || !Number.isSafeInteger(next) || next <= revision) {
          throw new Error('Missing save confirmation.')
        }
        revision = next
      }
    } catch (error) {
      stopped = true
      failed(error)
      throw error
    } finally {
      if (!stopped) pending = null
    }
  }
  // Coalesce pending changes. Never replay on top of another writer's revision.
  function queue() {
    if (stopped) return false
    dirty = true
    if (!pending && !paused) {
      pending = Promise.resolve().then(write)
      void pending.catch(() => { /* failed() reports errors for fire-and-forget preferences. */ })
    }
    return true
  }

  if (Object.entries(book.entries).some(([ref, value]) => initial.book.entries[ref] !== value)) queue()

  const storage: Services['preferences'] = {
    defaults: defaults([]),
    read: () => preferences,
    readAnchor: () => anchor,
    write(value) { preferences = value; queue() },
    writeAnchor(value) { anchor = value; queue() },
  }
  return {
    book,
    preferences: storage,
    saveBook(value: LinkBook) {
      if (stopped) return false
      book = value
      return queue()
    },
    // Finish changes already made before the switch. While the controls are
    // inert, defer background reconciliation until the user cancels or stays.
    pauseWrites() {
      paused = true
      return pending
    },
    resumeWrites() {
      paused = false
      if (dirty) queue()
    },
    flush: () => pending ?? Promise.resolve(),
    dispose() { stopped = true },
  }
}
