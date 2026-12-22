// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Preview } from '../../preview/Preview'
import type { LinkBook } from '../../src/links/types'
import { sampleIdentity, sampleIssueIds, sampleProjectIds } from '../../preview/fixtures'
import { createSampleReads } from '../../preview/reads'
import { sampleSessionRefs } from '../../preview/sessions'
import { previewStorage } from '../../preview/storage'

beforeEach(() => {
  Object.assign(HTMLDialogElement.prototype, {
    showModal(this: HTMLDialogElement) { this.open = true },
    close(this: HTMLDialogElement) { this.open = false },
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  window.history.replaceState(null, '', '/')
  window.localStorage.clear()
})

function sampleEvent(label: string) {
  fireEvent.click(screen.getByRole('button', { name: 'Sample data' }))
  fireEvent.click(within(screen.getByRole('group', { name: 'Sample controls' })).getByRole('button', { name: label }))
}

it('opens cold Home without reading Linear and keeps the pending child conversation local', async () => {
  window.history.replaceState(null, '', '#home')
  const reads = createSampleReads()
  const record = vi.fn()
  render(<Preview reads={reads} onDestination={record} />)
  expect(screen.getByRole('heading', { level: 1, name: 'Home' })).toBeVisible()
  expect(reads.getSnapshot().counts.total).toBe(0)

  fireEvent.click(screen.getByRole('button', { name: /Open Verify export compatibility/ }))
  expect(screen.getByRole('heading', { name: 'Verify export compatibility' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Back' }))
  expect(screen.getByRole('heading', { name: 'Home' })).toBeVisible()
  expect(reads.getSnapshot().counts.total).toBe(0)
  expect(record).toHaveBeenCalledWith(expect.objectContaining({ kind: 'conversation' }))

  fireEvent.click(screen.getByRole('button', { name: 'Linear' }))
  expect(await screen.findByRole('heading', { name: 'Reporting infrastructure' })).toBeVisible()
  expect(screen.getAllByRole('button', { name: /^Unpin/ })).toHaveLength(2)
  expect(screen.getByText('Auto', { exact: true })).toBeVisible()
  expect(reads.getSnapshot().counts.catalog).toBeGreaterThan(0)
})

it('keeps a selected launch target when an automatic section goes quiet, and clears it on an account change', async () => {
  const record = vi.fn()
  render(<Preview onDestination={record}/>)
  const issue = await screen.findByRole('button', { name: 'Start session on MOB-12' })
  fireEvent.click(issue)
  const label = 'Mobile onboarding · MOB-12 · Polish the first-run checklist'
  expect(screen.getByText(label)).toBeVisible()
  expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
  sampleEvent('Idle')
  expect(screen.getByText(label)).toBeVisible()
  expect(record).toHaveBeenCalledWith(expect.objectContaining({
    kind: 'start', target: { account: sampleIdentity, projectId: sampleProjectIds.mobile, issueId: sampleIssueIds.onboardingChecklist },
  }))

  sampleEvent('Switch account')
  expect(screen.queryByText(label)).toBeNull()
  expect(screen.queryByRole('button', { name: 'Back' })).toBeNull()
  expect(await screen.findByRole('heading', { name: 'Projects' })).toBeVisible()
  expect(screen.queryByText('Reporting infrastructure')).toBeNull()
  sampleEvent('Reset sample data')
  expect(await screen.findByRole('heading', { name: 'Reporting infrastructure' })).toBeVisible()
})

it('simulates a verified external destination in the preview and closes it on access loss', async () => {
  render(<Preview />)
  await screen.findByRole('button', { name: 'Migrate endpoints' })
  const chip = screen.getByRole('button', { name: 'Open in Linear · ENG-10' })
  fireEvent.click(chip)
  expect(screen.getByRole('heading', { name: 'Open in Linear' })).toBeVisible()
  expect(screen.getByText(/https:\/\/linear.app\/orbit-sample\/issue\/ENG-10/)).toBeVisible()
  expect(window.location.pathname).toBe('/')
  sampleEvent('Simulate access loss')
  expect(screen.getByRole('alert')).toHaveTextContent('Linear access is unavailable.')
  expect(screen.queryByText(/https:\/\/linear.app\/orbit-sample/)).toBeNull()
  expect(screen.queryByRole('button', { name: 'Back' })).toBeNull()
})


it('10 in Home’s Project picker links only the project in scoped storage and preserves pins', async () => {
  window.history.replaceState(null, '', '#home')
  const reads = createSampleReads()
  const destinations = vi.fn()
  const outgoingRequests = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Unexpected preview request')).mock.calls
  const pinA = sampleProjectIds.reporting
  const storage = previewStorage(sampleIdentity)
  storage.write('preferences', { pins: [sampleProjectIds.developer, sampleProjectIds.reporting] })
  render(<Preview reads={reads} onDestination={destinations}/>)
  const coldHomeReads = reads.getSnapshot().counts.total
  const pinsBeforeSave = storage.read('preferences')
  fireEvent.click(screen.getByRole('button', { name: 'Link to Linear · Sketch dashboard rollout notes' }))
  const editor = within(screen.getByRole('dialog', { name: 'Link to Linear' }))
  const combobox = await editor.findByRole('combobox')
  expect(editor.getByRole('checkbox', { name: 'My projects' })).toBeChecked()
  fireEvent.change(combobox, { target: { value: '10' } })
  expect(await editor.findAllByRole('option')).toHaveLength(2)
  fireEvent.keyDown(combobox, { key: 'Enter' })
  expect(editor.getByRole('button', { name: 'Save' })).toBeDisabled()
  fireEvent.click(editor.getByRole('option', { name: /Migrate endpoints/ }))
  fireEvent.click(editor.getByRole('button', { name: 'Save' }))
  expect(await screen.findByText('Reporting infrastructure', { exact: true })).toBeVisible()
  const saved = (storage.read('links') as LinkBook).entries[sampleSessionRefs.unlinked]
  const pinsAfterSave = storage.read('preferences')
  const starts = destinations.mock.calls.filter(([destination]) => destination.kind === 'start')
  expect(saved).toMatchObject({ primary: null, directProjectId: pinA, related: [] })
  expect(pinsAfterSave).toEqual(pinsBeforeSave)
  expect([coldHomeReads, starts.length, outgoingRequests.length]).toEqual([0, 0, 0])
  expect(reads.getSnapshot().counts.projects).toBe(0)
})

it('stores an issue promotion and preserves the original primary and created issue separately', async () => {
  window.history.replaceState(null, '', '#home')
  const storage = previewStorage(sampleIdentity)
  render(<Preview/>)
  fireEvent.click(screen.getByRole('button', { name: 'Link to Linear · ENG-10 — Review endpoint changes' }))
  const editor = within(screen.getByRole('dialog', { name: 'Link to Linear' }))
  await editor.findByRole('button', { name: 'Make DES-10 primary' })
  expect(editor.getByText('Chosen manually')).toBeVisible()
  const card = screen.getAllByRole('article', { hidden: true }).find(node => node.textContent?.includes('Review endpoint changes'))
  expect(card).toBeDefined()
  expect(within(card!).getByText('ENG-42', { exact: true })).toBeVisible()
  fireEvent.click(editor.getByRole('button', { name: 'Make DES-10 primary' }))
  fireEvent.click(editor.getByRole('button', { name: 'Save' }))
  expect(await within(card!).findByText('DES-10', { exact: true })).toBeVisible()
  expect(within(card!).getByText('ENG-42', { exact: true })).toBeVisible()
  expect(storage.read('links')).toMatchObject({ entries: {
    [sampleSessionRefs.reporting]: {
      primary: sampleIssueIds.otherTen, directProjectId: null, related: [sampleIssueIds.migrateEndpoints], revision: 2,
    },
  } })
})

it.each(['account', 'deny'] as const)('dismisses an active Home editor on %s and drops the staged edit', async (event) => {
  window.history.replaceState(null, '', '#home')
  const source = createSampleReads()
  render(<Preview reads={source}/>)
  fireEvent.click(screen.getByRole('button', { name: 'Link to Linear · Sketch dashboard rollout notes' }))
  const editor = within(screen.getByRole('dialog', { name: 'Link to Linear' }))
  fireEvent.click(await editor.findByRole('option', { name: /Reporting infrastructure/ }))
  expect(editor.getByRole('button', { name: 'Save' })).toBeEnabled()

  act(() => source.run(event))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(previewStorage(sampleIdentity).read('links')).toBeNull()
  if (event === 'deny') expect(screen.getByRole('alert')).toHaveTextContent('Linear access is unavailable.')
  else expect(screen.queryByText('Sketch dashboard rollout notes')).toBeNull()
})

it('keeps an unscoped bare key on cold Home from authorizing a lookup', async () => {
  window.history.replaceState(null, '', '#home')
  const storage = previewStorage(sampleIdentity)
  storage.write('titles', { [sampleSessionRefs.unlinked]: 'ENG-10 — Sketch dashboard rollout notes' })
  const reads = createSampleReads()
  render(<Preview reads={reads}/>)
  fireEvent.click(screen.getByRole('button', { name: 'Link to Linear · ENG-10 — Sketch dashboard rollout notes' }))
  const editor = within(screen.getByRole('dialog', { name: 'Link to Linear' }))
  await editor.findByRole('combobox')
  expect(reads.getSnapshot().counts.lookup).toBe(0)

  fireEvent.click(editor.getByRole('button', { name: 'Issue' }))
  fireEvent.change(editor.getByRole('combobox'), { target: { value: 'ENG-10' } })
  expect(await editor.findByRole('option', { name: /Migrate endpoints/ })).toBeVisible()
  expect(reads.getSnapshot().counts.lookup).toBe(1)
})

it('preserves a staged Home edit when a delayed issue arrives', async () => {
  window.history.replaceState(null, '', '#home')
  const reads = createSampleReads()
  render(<Preview reads={reads}/>)
  fireEvent.click(screen.getByRole('button', { name: 'Link to Linear · Sketch dashboard rollout notes' }))
  const editor = within(screen.getByRole('dialog', { name: 'Link to Linear' }))
  fireEvent.click(await editor.findByRole('option', { name: /Reporting infrastructure/ }))
  expect(editor.getByRole('button', { name: 'Save' })).toBeEnabled()

  vi.useFakeTimers()
  try {
    act(() => reads.run('insert'))
    await act(async () => { await vi.runAllTimersAsync() })
  } finally {
    vi.useRealTimers()
  }
  expect(reads.getSnapshot().revision).toBe(2)
  expect(editor.getByRole('button', { name: 'Save' })).toBeEnabled()
  fireEvent.click(editor.getByRole('button', { name: 'Save' }))
  expect(await screen.findByText('Reporting infrastructure', { exact: true })).toBeVisible()
})


it.each(['account', 'deny'] as const)('aborts an in-flight issue verification on %s before persisting', async (event) => {
  window.history.replaceState(null, '', '#home')
  const source = createSampleReads()
  const reader = source.getSnapshot().reader
  const read = reader.read.bind(reader)
  let pendingSignal: AbortSignal | undefined
  let release: (() => void) | undefined
  const delay = new Promise<void>(resolve => { release = resolve })
  vi.spyOn(reader, 'read').mockImplementation(async (request, signal) => {
    const result = await read(request, signal)
    if (request.operation === 'get_issue' && request.args.id === sampleIssueIds.migrateEndpoints) {
      pendingSignal = signal
      await delay
    }
    return result
  })
  render(<Preview reads={source}/>)
  fireEvent.click(screen.getByRole('button', { name: 'Link to Linear · Sketch dashboard rollout notes' }))
  const editor = within(screen.getByRole('dialog', { name: 'Link to Linear' }))
  fireEvent.click(await editor.findByRole('button', { name: 'Issue' }))
  fireEvent.change(editor.getByRole('combobox'), { target: { value: 'ENG-10' } })
  fireEvent.click(await editor.findByRole('option', { name: /Migrate endpoints/ }))
  fireEvent.click(editor.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(pendingSignal?.aborted).toBe(false))

  act(() => source.run(event))
  expect(pendingSignal?.aborted).toBe(true)
  await act(async () => { release?.() })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(previewStorage(sampleIdentity).read('links')).toBeNull()
})

it.each([
  ['Project', 'No matching projects. Try another name or change the filters.'],
  ['Issue', 'No other matches.'],
])('refreshes an open %s lookup after a delayed issue arrives without clearing the draft', async (mode, empty) => {
  window.history.replaceState(null, '', '#home')
  const source = createSampleReads()
  render(<Preview reads={source}/>)
  fireEvent.click(screen.getByRole('button', { name: 'Link to Linear · Sketch dashboard rollout notes' }))
  const editor = within(screen.getByRole('dialog', { name: 'Link to Linear' }))
  fireEvent.click(await editor.findByRole('option', { name: /Developer experience/ }))
  fireEvent.click(editor.getByRole('button', { name: mode }))
  const input = editor.getByRole('combobox')
  fireEvent.change(input, { target: { value: 'ENG-9' } })
  expect(await editor.findByText(empty)).toBeVisible()

  vi.useFakeTimers()
  try {
    act(() => source.run('insert'))
    await act(async () => { await vi.runAllTimersAsync() })
  } finally {
    vi.useRealTimers()
  }

  expect(source.getSnapshot().revision).toBe(2)
  expect(await editor.findByRole('option', { name: /Check baseline export totals/ })).toBeVisible()
  expect(editor.getByRole('combobox')).toBe(input)
  expect(input).toHaveValue('ENG-9')
  const save = editor.getByRole('button', { name: 'Save' })
  expect(save).toBeEnabled()
  fireEvent.click(save)
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  const saved = previewStorage(sampleIdentity).read('links') as LinkBook
  expect(saved.entries[sampleSessionRefs.unlinked]).toMatchObject({
    primary: null, directProjectId: sampleProjectIds.developer, related: [],
  })
})

it('updates the cached Home project after a simulated move without loading project pages', async () => {
  const source = createSampleReads()
  render(<Preview reads={source}/>)
  await screen.findByRole('button', { name: 'Migrate endpoints' })
  fireEvent.click(screen.getByRole('button', { name: 'Home' }))
  const card = within(screen.getByRole('button', {
    name: 'Link to Linear · ENG-10 — Review endpoint changes',
  }).closest('article')!)
  expect(card.getByText('Reporting infrastructure', { exact: true })).toBeVisible()
  const counts = source.getSnapshot().counts

  sampleEvent('Move ENG-10 and fail its page')

  expect(await card.findByText('Developer experience', { exact: true })).toBeVisible()
  expect(card.queryByText('Reporting infrastructure', { exact: true })).toBeNull()
  expect(source.getSnapshot().counts).toMatchObject({
    total: counts.total + 1, resolve: counts.resolve + 1, projects: counts.projects, catalog: counts.catalog,
  })
})

it('shows the moved issue in Home when the move happens inside a Projects conversation', async () => {
  const source = createSampleReads()
  render(<Preview reads={source}/>)
  await screen.findByRole('button', { name: 'Migrate endpoints' })
  fireEvent.click(screen.getByRole('button', { name: /Open Verify export compatibility/ }))
  expect(screen.getByRole('heading', { name: 'Verify export compatibility' })).toBeVisible()
  const counts = source.getSnapshot().counts
  sampleEvent('Move ENG-10 and fail its page')
  fireEvent.click(screen.getByRole('button', { name: 'Home' }))
  const card = within(screen.getByRole('button', { name: /Open Verify export compatibility/ }).closest('article')!)
  expect(await card.findByText('Developer experience')).toBeVisible()
  expect(source.getSnapshot().counts).toMatchObject({
    total: counts.total + 1, resolve: counts.resolve + 1, projects: counts.projects, catalog: counts.catalog,
  })
})

it('keeps cold Home read-free during a simulated move', () => {
  window.history.replaceState(null, '', '#home')
  const source = createSampleReads()
  render(<Preview reads={source}/>)
  sampleEvent('Move ENG-10 and fail its page')
  expect(source.getSnapshot().counts.total).toBe(0)
})

it('updates the open Projects picker when a delayed issue arrives', async () => {
  const source = createSampleReads()
  render(<Preview reads={source}/>)
  const project = within(await screen.findByRole('region', { name: 'Reporting infrastructure' }))
  await project.findByRole('button', { name: 'Migrate endpoints' })
  let input: HTMLElement

  vi.useFakeTimers()
  try {
    sampleEvent('Insert a delayed issue')
    fireEvent.click(screen.getByRole('button', { name: 'Choose projects' }))
    input = screen.getByRole('combobox', { name: 'Find a project or issue' })
    await act(async () => { fireEvent.change(input, { target: { value: 'ENG-9' } }) })
    expect(screen.getByText('No matching projects. Try another name or change the filters.')).toBeVisible()
    expect(screen.queryByRole('option', { name: /Check baseline export totals/ })).toBeNull()
    await act(async () => { await vi.advanceTimersByTimeAsync(450) })
  } finally {
    vi.useRealTimers()
  }

  expect(await project.findByRole('button', { name: 'Check baseline export totals' })).toBeVisible()
  expect(await screen.findByRole('option', { name: /Check baseline export totals/ })).toBeVisible()
  expect(screen.getByRole('combobox', { name: 'Find a project or issue' })).toBe(input)
  expect(input).toHaveValue('ENG-9')
})

it('switches from Linear to Home and back with the same data', async () => {
  const reads = createSampleReads()
  render(<Preview reads={reads}/>)
  await screen.findByRole('button', { name: 'Migrate endpoints' })
  await act(async () => {})
  const first = reads.getSnapshot().counts
  fireEvent.click(screen.getByRole('button', {name:'Home'}))
  fireEvent.click(screen.getByRole('button', {name:'Linear'}))
  expect(await screen.findByRole('button', { name: 'Migrate endpoints' })).toBeVisible()
  await act(async () => {})
  expect(reads.getSnapshot().counts).toBe(first)
})
