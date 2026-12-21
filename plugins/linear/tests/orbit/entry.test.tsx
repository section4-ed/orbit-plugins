// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { createSampleReads } from '../../preview/reads'
import { sampleLinkBook, sampleSessionRefs, sampleSessions } from '../../preview/sessions'
import { sampleProjectIds } from '../../preview/fixtures'
import { defaults } from '../../src/view/preferences'
import type { ReadRequest } from '../../src/data/types'
import { OrbitView } from '../../src/orbit/entry'

afterEach(cleanup)
function host(sessionRef?: string) {
  const {reader} = createSampleReads().getSnapshot()
  const {identity} = reader
  const sessions = sampleSessions(identity)
  const book = sampleLinkBook(identity)
  let revision = 0
  const call = vi.fn(async (method: string, input?: unknown) => {
    switch (method) {
      case 'connect': return {identity, sessions, book, sessionRef, revision, preferences: defaults([sampleProjectIds.reporting])}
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
