// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { sampleIdentity as identity, sampleProjectIds } from '../../preview/fixtures'
import { createSampleReads } from '../../preview/reads'
import type { ReadRequest } from '../../src/data/types'
import { createView } from '../../src/orbit/services'
import { defaults } from '../../src/view/preferences'
import { sampleLinkBook, sampleSessions } from '../../preview/sessions'

const [a,b] = [sampleProjectIds.reporting, sampleProjectIds.developer]
const controllers: AbortController[] = []
afterEach(() => {
  for (const controller of controllers.splice(0)) controller.abort()
  vi.useRealTimers()
})

function fixture(links = false) {
  const cache: Record<string,string> = {}
  const source = createSampleReads()
  const { reader } = source.getSnapshot()
  const calls: string[] = []
  const referenced: unknown[] = []
  const read = vi.fn(reader.read)
  const sessions = links ? sampleSessions(identity) : {revision:0, families:[]}
  const book = links ? sampleLinkBook(identity) : { entries:{} }
  let revision = 0
  async function open() {
    const controller = new AbortController()
    controllers.push(controller)
    const failed = vi.fn()
    const view = await createView({
      async call(method: string, input?: unknown) {
        calls.push(method)
        switch(method) {
          case 'connect': return Object.freeze({identity, sessions, book, revision, provider:'codex',
            preferences: defaults([a,b]), capabilities:['view.cache'], viewCache:{...cache}})
          case 'cache': {
            const {key,value} = input as {key:string,value:string|null}
            if (value === null) delete cache[key]
            else cache[key] = value
            return true
          }
          case 'read': return read(input as ReadRequest, controller.signal)
          case 'snapshot': return sessions
          case 'labels': referenced.push(input); return
          case 'save': return ++revision
        }
      },
    }, 'tab', controller.signal, failed, vi.fn())
    view.model.setVisible(true)
    return { model:view.model, close:() => controller.abort(), failed }
  }
  async function seed() {
    const view = await open()
    await view.model.refresh()
    await vi.waitFor(() => expect(cache['project:' + b]).toBeDefined())
    view.close()
    calls.length = referenced.length = 0
    read.mockClear()
  }
  return { open, seed, source, read, cache, calls, referenced }
}

it('restores complete pages after a new connect and rechecks a cached link only on click', async () => {
  const { seed, open, read, calls, cache } = fixture()
  await seed()
  expect(Object.keys(cache).sort()).toEqual(['catalog','project:'+a,'project:'+b])
  expect(JSON.stringify(cache)).not.toMatch(/description|cursor|members|sessions/)
  const { model } = await open()
  const {sections, refreshing} = model.getSnapshot().monitor
  expect(sections.every(section => section.tree?.byId.size)).toBe(true)
  expect(refreshing).toBe(false)
  await new Promise(resolve => setTimeout(resolve, 0))
  expect(read).not.toHaveBeenCalled()
  const issue = sections[0]!.tree!.roots[0]!.issue
  model.external(issue.url!)
  await vi.waitFor(() => expect(calls).toContain('external'))
  expect(read.mock.calls.map(([request]) => request.operation)).toEqual(['get_issue'])
  await model.refresh()
  expect(read.mock.calls.some(([request]) => request.operation === 'list_projects')).toBe(true)
})

it('only fetches the missing or malformed project on a warm return', async () => {
  const { seed, open, read, cache } = fixture()
  await seed()
  cache['project:'+a] = cache['project:'+b]!
  const { model } = await open()
  expect(model.getSnapshot().monitor.sections[1]?.tree).toBeTruthy()
  await vi.waitFor(() => expect(model.getSnapshot().monitor.sections[0]?.tree).toBeTruthy())
  expect(read.mock.calls.length).toBeGreaterThan(0)
  for (const [request] of read.mock.calls) expect(request).toMatchObject({operation:'list_issues',args:{project:a}})
})

it('shows stale rows while syncing, keeps them after a transient error and clears them on denial', async () => {
  const { seed, open, cache, source, read } = fixture()
  await seed()
  const old = JSON.parse(cache.catalog!)
  cache.catalog = JSON.stringify({...old,time:Date.now()-301_000})
  source.run('move')
  const { model, failed } = await open()
  const before = model.getSnapshot().monitor
  expect(before.sections[1]!.tree).toBeTruthy()
  expect(before.refreshing).toBe(true)
  await model.refresh()
  expect(model.getSnapshot().monitor.sections[1]?.error).toBeTruthy()
  expect(model.getSnapshot().monitor.sections[1]?.tree).toBe(before.sections[1]!.tree)
  read.mockRejectedValueOnce(new Error('denied'))
  await model.refresh()
  expect(failed).toHaveBeenCalledWith(expect.any(String), 'revoked')
  expect(model.getSnapshot().monitor.sections).toHaveLength(0)
})

it('never publishes clickable labels using cached evidence', async () => {
  const { seed, open, read, referenced } = fixture(true)
  await seed()
  read.mockImplementation(() => new Promise(() => {}))
  await open()
  await vi.waitFor(() => expect(referenced.length).toBeGreaterThan(0))
  expect(JSON.stringify(referenced)).not.toContain('"reference"')
  expect(read.mock.calls.every(([request]) => request.operation === 'get_issue')).toBe(true)
})

it('retains recent rows across an unpin and immediate re-pin without paging', async () => {
  const { seed, open, read } = fixture()
  await seed()
  const { model } = await open()
  const first = model.getSnapshot().monitor.sections[0]!
  first.pin()
  expect(model.getSnapshot().monitor.sections).toHaveLength(1)
  model.getSnapshot().monitor.choose({ project: first.project })
  expect(model.getSnapshot().monitor.sections[1]?.tree?.byId.size).toBe(first.tree!.byId.size)
  await new Promise(resolve => setTimeout(resolve, 0))
  expect(read).not.toHaveBeenCalled()
})

it('leaves the view usable when verifying a cached destination outlasts its gesture', async () => {
  const { seed, open, calls } = fixture()
  await seed()
  const { model, failed } = await open()
  const issue = model.getSnapshot().monitor.sections[0]!.tree!.roots[0]!.issue
  const clock = vi.spyOn(performance, 'now').mockReturnValue(100)
  try {
    model.external(issue.url!)
    clock.mockReturnValue(16_100)
    await vi.waitFor(() => expect(model.getSnapshot().actionError).toBeTruthy())
    expect(calls).not.toContain('external')
    expect(failed).not.toHaveBeenCalled()
  } finally { clock.mockRestore() }
})
