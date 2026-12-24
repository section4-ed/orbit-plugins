// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { sampleSessions } from '../../preview/sessions'
import { createSampleReads } from '../../preview/reads'
import type { ProjectsModel } from '../../src/view/state'
import type { Connection } from '../../src/orbit/reader'
import { watchCards } from '../../src/orbit/cards'

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

function fixture(live = true) {
  vi.useFakeTimers()
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
  const {identity} = createSampleReads().getSnapshot().reader
  const sessions = sampleSessions(identity)
  const update = vi.fn()
  const revoke = vi.fn()
  let wake!: () => void
  let answer: unknown = sessions
  const call = vi.fn(async (method: string, _input?: unknown) => method === 'waitCards'
    ? new Promise<void>(resolve => { wake = resolve }) : answer)
  const watcher = watchCards({call}, {identity,sessions} as Connection, { setSessions:update } as unknown as ProjectsModel, revoke, live)
  return { watcher, call, update, sessions, revoke, identity,
    respond(value: unknown) { answer = value },
    visibility(hide: boolean) { hidden.mockReturnValue(hide); document.dispatchEvent(new Event('visibilitychange')) },
    async signal() { wake(); await vi.advanceTimersByTimeAsync(100) },
  }
}

it('does no idle polling, reuses unchanged families, applies ordering and catches up after hiding', async () => {
  const f = fixture()
  try {
    await vi.advanceTimersByTimeAsync(60_000)
    expect(f.call.mock.calls).toEqual([['waitCards']])
    const [one, two] = f.sessions.families
    const changed = { ...one!, activity:'idle' }
    const revision = f.sessions.revision + 1
    f.respond({identity:f.identity, revision, changed:[changed], order:[two!.root,one!.root]})
    await f.signal()
    expect(f.update).toHaveBeenCalledTimes(1)
    expect(f.update.mock.calls[0]![0].families).toEqual([two,changed])
    expect(f.update.mock.calls[0]![0].families[0]).toBe(two)
    f.visibility(true)
    await f.signal()
    expect(f.call.mock.calls.map(([name]) => name)).toEqual(['waitCards','cardChanges','waitCards'])
    f.respond({reset:{...f.sessions, revision:revision+1}})
    f.visibility(false)
    await vi.advanceTimersByTimeAsync(0)
    expect(f.call.mock.calls[3]).toEqual(['cardChanges',{revision}])
    expect(f.update).toHaveBeenCalledTimes(2)
    f.watcher.dispose()
    await f.signal()
    expect(f.call).toHaveBeenCalledTimes(5)
  } finally { f.watcher.dispose() }
})

it('rejects another account before applying changes', async () => {
  const f = fixture()
  try {
    f.respond({identity:{...f.identity,userId:'other'},revision:100,changed:[]})
    await f.signal()
    expect(f.revoke).toHaveBeenCalledOnce()
    expect(f.update).not.toHaveBeenCalled()
    expect(f.call).toHaveBeenCalledTimes(2)
  } finally { f.watcher.dispose() }
})

it('uses snapshots only on a legacy host and suspends them while hidden', async () => {
  const f = fixture(false)
  try {
    await vi.advanceTimersByTimeAsync(1500)
    f.visibility(true)
    await vi.advanceTimersByTimeAsync(9000)
    expect(f.call.mock.calls).toEqual([['snapshot']])
    expect(f.update).not.toHaveBeenCalled()
  } finally { f.watcher.dispose() }
})

it('retains the last revision across a malformed reset and recovers on retry', async () => {
  const f = fixture()
  try {
    const revision = f.sessions.revision + 1
    f.respond({ reset: { identity: f.identity, revision } })
    await f.signal()
    expect(f.update).not.toHaveBeenCalled()
    f.respond({ reset: { ...f.sessions, revision } })
    await vi.advanceTimersByTimeAsync(1500)
    expect(f.call.mock.calls[2]).toEqual(['cardChanges', { revision: f.sessions.revision }])
    expect(f.update).toHaveBeenCalledOnce()
  } finally { f.watcher.dispose() }
})

it('does not inspect a late patch while hidden', async () => {
  const f = fixture()
  try {
    const inspect = vi.fn(() => [])
    f.respond({ identity: f.identity, revision: 2, get changed() { return inspect() } })
    const pending = f.watcher.refresh()
    f.visibility(true)
    await pending
    expect(inspect).not.toHaveBeenCalled()
    expect(f.update).not.toHaveBeenCalled()
  } finally { f.watcher.dispose() }
})
