// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { sampleIdentity, sampleIssueIds, sampleProjectIds, switchedAccount, switchedIdentity } from '../../preview/fixtures'
import { createSampleReads } from '../../preview/reads'
import { sampleLinkBook, sampleSessionRefs, sampleSessions } from '../../preview/sessions'
import type { LinkBook, Snapshot } from '../../src/links/types'
import { Projects } from '../../src/view/Projects'
import { defaults } from '../../src/view/preferences'
import { createModel, type Target } from '../../src/view/state'

const connection = { provider: 'codex' } as const
const pinA = sampleProjectIds.reporting
const pinB = sampleProjectIds.developer
const models: ReturnType<typeof createModel>[] = []

afterEach(() => {
  cleanup()
  for (const model of models.splice(0)) model.dispose()
  vi.restoreAllMocks()
})

function setup(pins = [pinA, pinB], scope?: { sessions: Snapshot; book: LinkBook }) {
  const reads = createSampleReads()
  const { reader } = reads.getSnapshot()
  let prefs = defaults(pins)
  const starts: Target[] = []
  const opened = vi.fn(async (_ref: string, _returnKey: string) => {})
  const external = vi.fn(async (_url: string) => {})
  const model = createModel({
    reader,
    sessions: scope?.sessions ?? sampleSessions(reader.identity),
    book: scope?.book ?? sampleLinkBook(reader.identity),
    preferences: {
      defaults: prefs,
      read: () => prefs,
      write: value => { prefs = value },
      readAnchor: () => null,
      writeAnchor: vi.fn(),
    },
    openSession: opened,
    openExternal: external,
    requestStart: async target => { starts.push(target) },
  })
  models.push(model)
  return { model, reads, starts, opened, external, get prefs() { return prefs } }
}

const report = () => screen.getByRole('region', { name: 'Reporting infrastructure' })
const choose = () => screen.getByRole('button', { name: 'Choose projects' })

it('choosing ENG-10 pins and reveals it once and Back restores the same card', async () => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const scroller = this.closest('.stack-scroll')
    const y = this.matches('.activity-card') ? 480 : this.matches('[data-issue-row]') ? 440 : 0
    const top = y - (this === scroller ? 0 : scroller?.scrollTop ?? 0)
    return new DOMRect(0, top, 400, this.matches('[data-project-heading]') ? 50 : 640)
  })
  const sample = setup([pinB])
  const view = render(<Projects connection={connection} model={sample.model}/>)
  await screen.findByRole('region', { name: 'Developer experience' })
  fireEvent.click(choose())
  const input = screen.getByRole('combobox')
  fireEvent.change(input, { target: { value: '10' } })
  await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(2))
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(input).toBeVisible()
  fireEvent.change(input, { target: { value: 'ENG-10' } })
  await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(1))
  fireEvent.keyDown(input, { key: 'Enter' })
  expect(sample.prefs.pins).toEqual([pinB, pinA])
  expect(screen.getByRole('heading', { name: 'Projects', level: 1 })).toBeVisible()
  const issueRow = (await within(report()).findByRole('button', { name: 'Migrate endpoints' })).closest('[data-issue-id]')!
  expect(within(issueRow as HTMLElement).getAllByText('ENG-10')).toHaveLength(1)
  const sessionTitle = within(issueRow as HTMLElement).getByText('Review endpoint changes', { exact: true })
  expect(sessionTitle).toHaveTextContent(/^Review endpoint changes$/)

  const scroller = view.container.querySelector<HTMLElement>('.stack-scroll')!
  scroller.scrollTop = 186
  const before = { cardY: sessionTitle.closest('article')!.getBoundingClientRect().y }
  fireEvent.click(sessionTitle)
  expect(sample.opened).toHaveBeenCalledWith(sampleSessionRefs.waitingChild, sampleSessionRefs.reporting)
  view.unmount()
  render(<Projects connection={connection} model={sample.model}/>)
  const returned = within(report()).getByText('Review endpoint changes', { exact: true })
  const afterReturn = { cardY: returned.closest('article')!.getBoundingClientRect().y }
  expect(afterReturn.cardY).toBe(before.cardY)
  expect(sample.starts).toEqual([])
})

it('preserves explicit folds through all issues and child-title search, and records both launch targets', async () => {
  const { model, starts, external } = setup()
  render(<Projects connection={connection} model={model}/>)
  await within(await screen.findByRole('region', { name: 'Reporting infrastructure' })).findByText('Review endpoint changes')
  fireEvent.click(within(report()).getByRole('button', { name: 'Collapse ENG-8' }))
  expect(within(report()).queryByText('Review endpoint changes')).toBeNull()
  fireEvent.click(screen.getByRole('checkbox', { name: 'All issues' }))
  expect(within(report()).getByText('Review endpoint changes')).toBeVisible()
  fireEvent.click(screen.getByRole('checkbox', { name: 'All issues' }))
  expect(within(report()).queryByText('Review endpoint changes')).toBeNull()
  const input = screen.getByRole('searchbox')
  fireEvent.change(input, { target: { value: 'Verify export compatibility' } })
  expect(within(report()).getByText('Review endpoint changes')).toBeVisible()
  fireEvent.click(within(report()).getByRole('button', { name: 'Open in Linear · ENG-10' }))
  expect(external).toHaveBeenCalledWith(expect.stringContaining('/issue/ENG-10'))
  fireEvent.click(within(report()).getByRole('button', { name: 'Start session on ENG-10' }))
  fireEvent.keyDown(input, { key: 'Escape' })
  expect(within(report()).queryByText('Review endpoint changes')).toBeNull()
  fireEvent.click(within(report()).getByRole('button', { name: 'Collapse Reporting infrastructure' }))
  fireEvent.click(within(report()).getByRole('button', { name: 'New session in Reporting infrastructure' }))
  expect(starts).toEqual([
    { account: sampleIdentity, projectId: pinA, issueId: sampleIssueIds.migrateEndpoints },
    { account: sampleIdentity, projectId: pinA },
  ])
})

it('keeps one waiting card when an exact issue move precedes a failed tree refresh', async () => {
  const { model, reads } = setup()
  render(<Projects connection={connection} model={model}/>)
  await screen.findByRole('button', { name: 'Migrate endpoints' })
  reads.run('move')
  await act(async () => { await model.refresh() })
  const destination = within(screen.getByRole('region', { name: 'Developer experience' }))
  expect(destination.getByRole('button', { name: 'Retry' })).toBeVisible()
  expect(destination.getByText('Review endpoint changes', { exact: true })).toBeVisible()
  expect(screen.getAllByText('Review endpoint changes', { exact: true })).toHaveLength(1)
  expect(within(report()).queryByRole('button', { name: 'Migrate endpoints' })).toBeNull()
  fireEvent.click(destination.getByRole('button', { name: 'Retry' }))
  expect(await destination.findByRole('button', { name: 'Migrate endpoints' })).toBeVisible()
  expect(screen.getAllByText('Review endpoint changes', { exact: true })).toHaveLength(1)
})

function mixedScope() {
  const sessions = sampleSessions(sampleIdentity)
  const book = sampleLinkBook(sampleIdentity)
  const [foreignPrimary, foreignRelated] = switchedAccount.issues.map(issue => issue.uuid) as [string, string]
  const { reporting, developer } = sampleSessionRefs
  return {
    foreignIssues: [foreignPrimary, foreignRelated],
    sessions: {
      ...sessions,
      families: sessions.families.map(family => {
        if (family.root === reporting && family.origin) {
          return { ...family, origin: { ...family.origin, identity: switchedIdentity } }
        }
        if (family.root === developer) return { ...family, evidence: { identity: switchedIdentity } }
        return family
      }),
    },
    book: {
      ...book,
      entries: {
        ...book.entries,
        [reporting]: { primary: foreignPrimary, directProjectId: null, related: [],
          order: 0, source: 'manual' as const, revision: 1 },
        [developer]: { primary: null, directProjectId: pinB, related: [foreignRelated],
          order: 0, source: 'manual' as const, revision: 1 },
      },
    },
  }
}

it('resolves stored issue links only for session families in the active scope', async () => {
  const scope = mixedScope()
  const { model, reads } = setup([pinA, pinB], scope)
  const read = vi.spyOn(reads.getSnapshot().reader, 'read')
  const resolved = () => read.mock.calls.flatMap(([request]) =>
    request.operation === 'get_issue' ? [request.args.id] : [])
  render(<Projects connection={connection} model={model}/>)
  await screen.findByRole('button', { name: 'Start session on MOB-12' })
  expect(resolved()).toContain(sampleIssueIds.onboardingChecklist)
  for (const id of scope.foreignIssues) expect(resolved()).not.toContain(id)

  read.mockClear()
  await act(async () => { await model.refresh() })
  expect(resolved()).toContain(sampleIssueIds.onboardingChecklist)
  for (const id of scope.foreignIssues) expect(resolved()).not.toContain(id)
})

it('uses only in-scope session members for actions after a snapshot update', () => {
  const scope = mixedScope()
  const { model, opened } = setup([pinA, pinB], {
    ...scope,
    sessions: { ...scope.sessions, families: [] },
  })
  model.setSessions(scope.sessions)
  model.open(sampleSessionRefs.waitingChild)
  model.open(sampleSessionRefs.developer)
  model.open(sampleSessionRefs.mobile)
  expect(opened.mock.calls).toEqual([[sampleSessionRefs.mobile, sampleSessionRefs.mobile]])
})

it('restores the position and focus of the related reference used to open a conversation', async () => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const scroller = this.closest('.stack-scroll')
    const y = this.matches('.related') ? 840 : this.matches('.activity-card') ? 480 : 0
    const top = y - (this === scroller ? 0 : scroller?.scrollTop ?? 0)
    return new DOMRect(0, top, 400, this.matches('[data-project-heading]') ? 50 : 640)
  })
  const { model, opened } = setup()
  const relatedButton = () => screen.findByRole('button', { name: /Review endpoint changes · ENG-10/ })
  const view = render(<Projects connection={connection} model={model}/>)
  const related = await relatedButton()
  view.container.querySelector<HTMLElement>('.stack-scroll')!.scrollTop = 580
  const cardY = related.getBoundingClientRect().y
  related.focus()
  fireEvent.click(related, { detail: 0 })
  expect(opened).toHaveBeenCalledWith(sampleSessionRefs.waitingChild, sampleSessionRefs.reporting)

  view.unmount()
  render(<Projects connection={connection} model={model}/>)
  const returned = await relatedButton()
  expect(returned).toHaveFocus()
  expect(returned.getBoundingClientRect().y).toBe(cardY)
})

it('reports each catalog page without reconciling session links again', async () => {
  const {model} = setup([], {sessions:{revision:0, families:[]}, book:{entries:{}}})
  const progress = new Map<number, ReturnType<typeof model.getSnapshot>['placement']>()
  model.subscribe(() => {
    const {monitor, placement} = model.getSnapshot()
    if (monitor.initialProgress !== null) progress.set(monitor.initialProgress, placement)
  })
  model.setVisible(true)
  await model.refresh()
  expect([...progress.keys()]).toEqual([0, 2, 4])
  expect(new Set(progress.values()).size).toBe(1)
})

it('returns to a loaded view without another provider read and keeps manual sync live', async () => {
  const { model, reads } = setup()
  model.setVisible(true)
  await model.refresh()
  const first = reads.getSnapshot().counts
  expect(first.projects).toBeGreaterThan(0)
  expect(first.resolve).toBeGreaterThan(0)
  model.setVisible(false)
  model.setVisible(true)
  await new Promise(resolve => setTimeout(resolve, 0))
  expect(reads.getSnapshot().counts).toBe(first)
  await model.refresh()
  expect(reads.getSnapshot().counts.total).toBe(first.total * 2)
})

it('keeps every project section for an unlinked activity change', async () => {
  const {model} = setup()
  render(<Projects connection={connection} model={model}/>)
  await screen.findByRole('button', { name: 'Migrate endpoints' })
  const { sessions, monitor } = model.getSnapshot()
  expect(monitor.sections.length).toBeGreaterThan(1)
  const families = sessions.families.map(f => f.root === sampleSessionRefs.unlinked ? { ...f, stepLine: 'Changed' } : f)
  expect(families.some((f, i) => f !== sessions.families[i])).toBe(true)
  act(() => model.setSessions({ ...sessions, families }))
  expect(model.getSnapshot().monitor.sections).toBe(monitor.sections)
})

it('updates linked session details without rebuilding the issue tree', async () => {
  const {model} = setup()
  render(<Projects connection={connection} model={model}/>)
  await screen.findByText('Review endpoint changes')
  const {sessions, monitor} = model.getSnapshot()
  const families = sessions.families.map(f => f.root !== sampleSessionRefs.reporting ? f : {
    ...f, members: f.members.map(member => member.ref === f.openTarget
      ? {...member, stepLine:'Updated live step'} : member),
  })
  act(() => model.setSessions({ ...sessions, families }))
  expect(model.getSnapshot().monitor.sections).toBe(monitor.sections)
  expect(screen.getByText('Updated live step')).toBeVisible()
})
