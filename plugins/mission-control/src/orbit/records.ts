import type { ProjectsApi, SavedRecords } from '../../sdk/orbit-projects-v0.0.2'
import type { Preferences } from '../game/preferences'

/** How often, at most, the preferences are saved while they change (each second, as the day's points tick). */
export const SAVE_EVERY_MS = 20_000

/**
 * Mission Control's preferences in Orbit's saved records. Writes are coalesced and sent at most every SAVE_EVERY_MS, and
 * at once on `flush` (the view hidden or closing), so a day's points are kept without a save a second. The book is the
 * plugin's own and Mission Control never writes it: it goes back as it came. A save that fails (another writer moved the
 * revision, or access ended) stops saving and is reported once.
 */
export function createRecords(api: ProjectsApi, initial: SavedRecords, failed: (error: unknown) => void) {
  let { revision } = initial
  const { book, anchor } = initial
  let preferences: Preferences | null = null
  let dirty = false
  let stopped = false
  let pending: Promise<void> | null = null
  let timer: ReturnType<typeof setTimeout> | undefined

  async function write() {
    try {
      while (dirty && !stopped) {
        dirty = false
        const next = await api.call('save', { revision, book, preferences, anchor })
        if (typeof next !== 'number' || !Number.isSafeInteger(next) || next <= revision) throw new Error('Missing save confirmation.')
        revision = next
      }
    } catch (error) {
      if (!stopped) failed(error)
      stopped = true
    } finally {
      pending = null
    }
  }

  function flush(): Promise<void> {
    clearTimeout(timer)
    timer = undefined
    if (stopped || !dirty) return pending ?? Promise.resolve()
    pending ??= write()
    return pending
  }

  return {
    write(value: Preferences) {
      if (stopped) return
      preferences = value
      dirty = true
      timer ??= setTimeout(() => void flush(), SAVE_EVERY_MS)
    },
    flush,
    dispose() {
      clearTimeout(timer)
      stopped = true
    },
  }
}

export type Records = ReturnType<typeof createRecords>
