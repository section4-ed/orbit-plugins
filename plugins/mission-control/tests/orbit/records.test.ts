import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ProjectCall } from '../../sdk/orbit-projects-v0.0.2'
import { DEFAULT_PREFERENCES } from '../../src/game/preferences'
import { createRecords, SAVE_EVERY_MS } from '../../src/orbit/records'

const initial = { revision: 4, book: { entries: {} }, preferences: { old: true }, anchor: { a: 1 } }

/** Orbit's save: answers the next revision, or fails the way it says `fail`. */
function host(fail?: string) {
  let revision = initial.revision
  const saves: unknown[] = []
  const call = vi.fn(async (...[method, input]: ProjectCall) => {
    if (method !== 'save') throw new Error('unexpected')
    if (fail) throw new Error(fail)
    saves.push(input)
    return ++revision
  })
  return { api: { call }, saves }
}

afterEach(() => vi.useRealTimers())

describe('createRecords', () => {
  it('coalesces changes into one save per SAVE_EVERY_MS, sending the book and anchor back as they came', async () => {
    vi.useFakeTimers()
    const { api, saves } = host()
    const records = createRecords(api, initial, vi.fn())
    records.write({ ...DEFAULT_PREFERENCES, goal: 100 })
    records.write({ ...DEFAULT_PREFERENCES, goal: 200 })
    expect(saves).toEqual([])
    await vi.advanceTimersByTimeAsync(SAVE_EVERY_MS)
    expect(saves).toEqual([{ revision: 4, book: initial.book, anchor: initial.anchor, preferences: { ...DEFAULT_PREFERENCES, goal: 200 } }])
  })

  it('saves at once on flush, from the revision the last save answered', async () => {
    const { api, saves } = host()
    const records = createRecords(api, initial, vi.fn())
    records.write(DEFAULT_PREFERENCES)
    await records.flush()
    records.write({ ...DEFAULT_PREFERENCES, best: 9 })
    await records.flush()
    expect(saves.map((s) => (s as { revision: number }).revision)).toEqual([4, 5])
    await records.flush()
    expect(saves).toHaveLength(2)
  })

  it('stops saving after a failed save, and says so once', async () => {
    const { api } = host('conflict')
    const failed = vi.fn()
    const records = createRecords(api, initial, failed)
    records.write(DEFAULT_PREFERENCES)
    await records.flush()
    records.write(DEFAULT_PREFERENCES)
    await records.flush()
    expect(failed).toHaveBeenCalledTimes(1)
    expect(api.call).toHaveBeenCalledTimes(1)
  })
})
