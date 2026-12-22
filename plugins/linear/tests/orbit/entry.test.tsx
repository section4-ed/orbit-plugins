// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { createSampleReads } from '../../preview/reads'
import { sampleLinkBook, sampleSessionRefs, sampleSessions } from '../../preview/sessions'
import { sampleProjectIds } from '../../preview/fixtures'
import { defaults } from '../../src/view/preferences'
import type { ReadRequest } from '../../src/data/types'
import type { ConnectionProvider } from '../../sdk/orbit-projects-v0.0.2'
import { createRecords } from '../../src/orbit/records'
import { OrbitView } from '../../src/orbit/entry'

afterEach(cleanup)
function host(sessionRef?: string, provider: ConnectionProvider = 'codex', capabilities = ['connections.change']) {
  const reads = createSampleReads()
  if (provider === 'claude') reads.run('account')
  const {reader} = reads.getSnapshot()
  const {identity} = reader
  const sessions = sampleSessions(identity)
  const book = sampleLinkBook(identity)
  let revision = 0
  const call = vi.fn(async (method: string, input?: unknown) => {
    switch (method) {
      case 'connect': return {provider, capabilities, identity, sessions, book, sessionRef, revision, preferences: defaults([sampleProjectIds.reporting])}
      case 'read': return reader.read(input as ReadRequest, new AbortController().signal)
      case 'snapshot': return sessions
      case 'save': return ++revision
    }
  })
  return {call}
}

it('opens the waiting child and passes only confirmed references to Home', async () => {
  const api = host()
  render(<OrbitView api={api} kind="tab"/>)
  await screen.findByRole('button', {name:'Migrate endpoints'})
  fireEvent.click(screen.getByText('Review endpoint changes'))
  await waitFor(() => expect(api.call).toHaveBeenCalledWith('open', {
    ref:sampleSessionRefs.waitingChild, returnKey:sampleSessionRefs.reporting,
  }))
  expect(api.call).toHaveBeenCalledWith('labels', {labels:expect.arrayContaining([
    expect.objectContaining({ref:sampleSessionRefs.reporting, text:'ENG-10'}),
  ])})
})
it('opens just the requested editor, then commits and updates Home before returning', async () => {
  const api = host(sampleSessionRefs.unlinked)
  render(<OrbitView api={api} kind="action"/>)
  expect(await screen.findByRole('dialog', {name:'Link to Linear'})).toBeVisible()
  fireEvent.click(await screen.findByRole('option', {name:/Reporting infrastructure/}))
  fireEvent.click(screen.getByRole('button', {name:'Save'}))
  await waitFor(() => expect(api.call).toHaveBeenCalledWith('close'))
  expect(api.call).toHaveBeenCalledWith('save', expect.objectContaining({
    book:expect.objectContaining({entries:expect.objectContaining({
      [sampleSessionRefs.unlinked]:expect.objectContaining({directProjectId:sampleProjectIds.reporting, primary:null}),
    })}),
  }))
  expect(api.call.mock.calls.at(-1)).toEqual(['close'])
  expect(api.call.mock.calls.some(([m]) => m === 'compose')).toBe(false)
  expect(screen.queryByRole('heading', {name:'Projects'})).toBeNull()
  expect(screen.queryByRole('button', {name:'Change connection'})).toBeNull()
})
it('revokes an open editor on a late denial', async () => {
  const api = host(sampleSessionRefs.unlinked)
  render(<OrbitView api={api} kind="action"/>)
  const input = await screen.findByRole('combobox')
  api.call.mockRejectedValueOnce(new Error('denied'))
  fireEvent.change(input, {target:{value:'10'}})
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(await screen.findByRole('alert')).toHaveTextContent('access')
})

it('reconnects after a failed connection and publishes a changed Home issue before close', async () => {
  const api = host(sampleSessionRefs.unlinked)
  api.call.mockRejectedValueOnce(new Error('transient'))
  render(<OrbitView api={api} kind="action"/>)
  fireEvent.click(await screen.findByRole('button',{name:'Retry'}))
  fireEvent.click(await screen.findByRole('button',{name:'Issue'}))
  fireEvent.change(screen.getByRole('combobox'),{target:{value:'ENG-10'}})
  fireEvent.click(await screen.findByRole('option',{name:/Migrate endpoints/}))
  fireEvent.click(screen.getByRole('button',{name:'Save'}))
  await waitFor(() => expect(api.call).toHaveBeenCalledWith('close'))
  expect(api.call.mock.calls.slice(-3).map(([method]) => method)).toEqual(['save','labels','close'])
  expect(api.call.mock.calls.at(-2)?.[1]).toEqual({labels:[expect.objectContaining({ref:sampleSessionRefs.unlinked,text:'ENG-10'})]})
})

it('explains how to reconnect a revoked account without retrying a closed bridge', async () => {
  const api = host()
  api.call.mockRejectedValueOnce(new Error('denied'))
  render(<OrbitView api={api} kind="tab"/>)
  fireEvent.click(await screen.findByText('Connect Linear'))
  expect(screen.getByText(/Settings → Plugins → Linear/)).toBeVisible()
  expect(screen.getByText(/Settings → Connectors and connect Linear/)).toBeVisible()
  expect(screen.getByText(/reopen the Linear tab/)).toBeVisible()
  expect(screen.queryByRole('button', {name:'Retry'})).toBeNull()
  expect(screen.queryByText(/Connected to Linear/)).toBeNull()
  expect(api.call).toHaveBeenCalledTimes(1)
})

it('distinguishes a partial list, a failed continuation, zero visible projects and a successful retry', async () => {
  const api = host()
  const original = api.call.getMockImplementation()!
  let pages = 0
  let rejectPage!: (error: Error) => void
  const pending = new Promise<never>((_, reject) => { rejectPage = reject })
  api.call.mockImplementation(async (method, input) => {
    if (method === 'read' && (input as ReadRequest).operation === 'list_projects') {
      pages++
      if (pages === 2) return pending
      if (pages === 3) return {projects:[],hasNextPage:false}
      if (pages === 4) throw new Error('transient')
    }
    return original(method, input)
  })
  render(<OrbitView api={api} kind="tab"/>)
  expect(await screen.findByText(/2 found so far/)).toBeVisible()
  expect(screen.getByText('orbit-sample')).toBeVisible()
  expect(screen.getByRole('button', {name:'Choose projects'})).toBeDisabled()
  expect(screen.queryByText(/No matching projects/)).toBeNull()
  rejectPage(new Error('private diagnostic'))
  expect(await screen.findByRole('alert')).toHaveTextContent(/load Linear projects/)
  expect(screen.queryByText(/private diagnostic/)).toBeNull()
  fireEvent.click(screen.getByRole('button',{name:'Retry'}))
  expect(await screen.findByText(/No projects visible in orbit-sample/)).toBeVisible()
  fireEvent.click(screen.getByRole('button',{name:'Check again'}))
  expect(await screen.findByRole('alert')).toHaveTextContent(/refresh Linear projects/)
  expect(screen.getByText(/No projects visible in orbit-sample/)).toBeVisible()
  fireEvent.click(screen.getByRole('button',{name:'Retry'}))
  await screen.findByRole('region', {name:'Reporting infrastructure'})
  fireEvent.click(screen.getByRole('button',{name:'Choose projects'}))
  expect(screen.getAllByRole('option')).toHaveLength(4)
  expect(pages).toBe(6)
})

it.each([
  ['unavailable', /couldn’t find an available Linear connection/],
  ['cancelled', /selection was cancelled/],
] as const)('can retry an initial %s response without exposing account data', async (reason, message) => {
  const api = host(undefined, 'claude', [])
  api.call.mockRejectedValueOnce(new Error('Error from Orbit: ' + reason))
  render(<OrbitView api={api} kind="tab"/>)
  expect(await screen.findByRole('alert')).toHaveTextContent(message)
  expect(screen.queryByText(/Connected to Linear/)).toBeNull()
  expect(api.call.mock.calls).toEqual([['connect']])
  fireEvent.click(screen.getByRole('button', {name:'Retry'}))
  expect(await screen.findByText(/Connected to Linear via Claude Code/)).toHaveTextContent('orbit-sample-studio')
  expect(screen.queryByRole('button', {name:'Change connection'})).toBeNull()
  expect(api.call.mock.calls.filter(([method]) => method === 'connect')).toHaveLength(2)
})

it('keeps the current account after cancellation, unavailability or a failed picker call', async () => {
  const api = host()
  const original = api.call.getMockImplementation()!
  let finishChoice!: (result: 'unchanged') => void
  const choice = new Promise<'unchanged'>(resolve => { finishChoice = resolve })
  const choose = vi.fn()
    .mockReturnValueOnce(choice)
    .mockResolvedValueOnce('unavailable')
    .mockRejectedValueOnce(new Error('private diagnostic'))
  api.call.mockImplementation((method, input) => method === 'changeConnection' ? choose() : original(method, input))
  render(<OrbitView api={api} kind="tab"/>)
  await screen.findByRole('button', {name:'Migrate endpoints'})
  const button = screen.getByRole('button', {name:'Change connection'})
  expect(choose).not.toHaveBeenCalled()
  button.focus()
  fireEvent.click(button)
  expect(api.call).toHaveBeenLastCalledWith('changeConnection')
  expect(button).toHaveFocus()
  expect(button).toHaveAttribute('aria-disabled', 'true')
  fireEvent.click(button)
  expect(choose).toHaveBeenCalledOnce()
  finishChoice('unchanged')
  expect(await screen.findByText('Linear connection unchanged.')).toBeVisible()
  fireEvent.click(button)
  expect(await screen.findByText(/No verified Linear connection is available/)).toBeVisible()
  fireEvent.click(button)
  expect(await screen.findByText(/Couldn’t change the Linear connection/)).toBeVisible()
  expect(screen.queryByText(/private diagnostic/)).toBeNull()
  expect(screen.getByText(/Connected to Linear via Codex/)).toBeVisible()
  expect(screen.getByRole('button', {name:'Migrate endpoints'})).toBeVisible()
  expect(button).toHaveAttribute('aria-disabled', 'false')
  expect(api.call.mock.calls.filter(([method]) => method === 'connect')).toHaveLength(1)
})

it('disposes the changed view, ignores its pending reads and lets Orbit open the next account', async () => {
  const codex = host()
  const claude = host(undefined, 'claude')
  const original = codex.call.getMockImplementation()!
  let completeRead!: (response: unknown) => void
  const stalePage = new Promise(resolve => { completeRead = resolve })
  let oldPage: unknown
  codex.call.mockImplementation(async (method, input) => {
    if (method === 'changeConnection') return 'changed'
    const value = await original(method, input)
    if (method === 'read' && (input as ReadRequest).operation === 'list_projects') {
      oldPage = value
      return stalePage
    }
    return value
  })
  const view = render(<OrbitView key="old" api={codex} kind="tab"/>)
  await waitFor(() => expect(oldPage).toBeDefined())
  fireEvent.click(screen.getByRole('button', {name:'Change connection'}))
  expect(await screen.findByText('Opening the new Linear connection…')).toBeVisible()
  expect(screen.queryByText('orbit-sample')).toBeNull()
  expect(screen.queryByRole('heading', {name:'Projects'})).toBeNull()
  view.rerender(<OrbitView key="new" api={claude} kind="tab"/>)
  await screen.findByText('orbit-sample-studio')
  const oldCalls = codex.call.mock.calls.length
  await act(async () => { completeRead(oldPage); await stalePage })
  expect(codex.call.mock.calls).toHaveLength(oldCalls)
  expect(codex.call.mock.calls.filter(([method]) => method === 'connect')).toHaveLength(1)
  expect(screen.queryByText('orbit-sample')).toBeNull()
  expect(screen.queryByText('Review endpoint changes')).toBeNull()
  expect(screen.getByText(/Connected to Linear via Claude Code/)).toBeVisible()
})

it.each([false, true])('drains saves and requires the original switch gesture (expired %s)', async expired => {
  const api = host()
  const original = api.call.getMockImplementation()!
  let written!: () => void
  const saved = new Promise<void>(resolve => { written = resolve })
  const choose = vi.fn(async () => 'unchanged')
  api.call.mockImplementation(async (method, input) => {
    if (method === 'save') await saved
    if (method === 'changeConnection') return choose()
    return original(method, input)
  })
  render(<OrbitView api={api} kind="tab"/>)
  await screen.findByRole('button', {name:'Migrate endpoints'})
  fireEvent.click(screen.getByRole('switch', {name:'Include active'}))
  await waitFor(() => expect(api.call.mock.calls.some(([method]) => method === 'save')).toBe(true))
  const button = screen.getByRole('button', {name:'Change connection'})
  const time = vi.spyOn(performance, 'now').mockReturnValue(100)
  try {
    fireEvent.click(button)
    expect(choose).not.toHaveBeenCalled()
    if (expired) {
      time.mockReturnValue(16_000)
      fireEvent.keyDown(button, { key: 'Shift' })
    }
    written()
    if (expired) {
      expect(await screen.findByText(/Couldn’t change the Linear connection/)).toBeVisible()
      expect(choose).not.toHaveBeenCalled()
      fireEvent.click(button)
    }
    expect(await screen.findByText('Linear connection unchanged.')).toBeVisible()
  } finally { time.mockRestore() }
  expect(choose).toHaveBeenCalledOnce()
})

it('defers background saves during selection and coalesces them when the account stays', async () => {
  const { reader } = createSampleReads().getSnapshot()
  const { identity } = reader
  const call = vi.fn().mockResolvedValue(1)
  const records = createRecords({ call }, {
    identity, book: { entries: {} }, sessions: { ...sampleSessions(identity), families: [] }, revision: 0,
  }, vi.fn())
  await records.pauseWrites()
  records.preferences.write(defaults([]))
  records.preferences.write(defaults([sampleProjectIds.reporting]))
  await records.flush()
  expect(call).not.toHaveBeenCalled()
  records.resumeWrites()
  await records.flush()
  expect(call).toHaveBeenCalledExactlyOnceWith('save', expect.objectContaining({
    revision: 0, preferences: defaults([sampleProjectIds.reporting]),
  }))
})

it('measures a new guest after switching pages vs a retained guest', async () => {
  const api = host()
  const counts = () => api.call.mock.calls.filter(([method]) => method === 'read').length
  const view = render(<OrbitView api={api} kind="tab"/>)
  await screen.findByRole('button', {name:'Migrate endpoints'})
  await act(async () => {})
  const first = counts()
  expect(first).toBeGreaterThan(0)
  const visibility = vi.spyOn(document, 'visibilityState', 'get')
  try {
    for (const state of ['hidden','visible'] as const) {
      visibility.mockReturnValue(state)
      await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
    }
    const retained = counts() - first
    view.unmount()
    render(<OrbitView api={api} kind="tab"/>)
    await screen.findByRole('button', {name:'Migrate endpoints'})
    await act(async () => {})
    const recreated = counts() - first - retained
    expect(recreated).toBe(first)
    expect(retained).toBe(0)
  } finally { visibility.mockRestore() }
})

it('keeps Sync now busy until the last visible issue page settles', async () => {
  const api = host()
  const original = api.call.getMockImplementation()!
  const view = render(<OrbitView api={api} kind="tab"/>)
  const button = await screen.findByRole('button', {name:'Sync now'})
  await waitFor(() => expect(button).toBeEnabled())
  let release!: () => void
  const pending = new Promise<void>(resolve => { release = resolve })
  let blocked = false
  api.call.mockImplementation(async (method, input) => {
    const request = input as ReadRequest
    if (method === 'read' && request.operation === 'list_issues' && 'project' in request.args && request.args.cursor) {
      blocked = true
      await pending
    }
    return original(method, input)
  })
  fireEvent.click(button)
  await waitFor(() => expect(blocked).toBe(true))
  expect(button).toHaveAttribute('aria-busy','true')
  expect(button).toBeDisabled()
  expect(screen.getByRole('button', {name:'Migrate endpoints'})).toBeVisible()
  release()
  await waitFor(() => expect(button).toBeEnabled())
  expect(button).toHaveAttribute('aria-busy','false')
  view.unmount()
})
