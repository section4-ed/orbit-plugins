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
