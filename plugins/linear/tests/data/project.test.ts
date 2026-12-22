import { afterEach, describe, expect, it, vi } from 'vitest'
import { createProjectController } from '../../src/data/project'
import type { ProjectController, ProjectSnapshot } from '../../src/data/project'
import { createSampleReads } from '../../preview/reads'
import { sampleIssueIds, sampleProjectIds, sampleProjects, switchedProjects } from '../../preview/fixtures'
import { LinearReadError } from '../../src/data/reader'
import type { Reader } from '../../src/data/reader'

const [projectA, projectB] = sampleProjects
const controllers: ProjectController[] = []

afterEach(() => {
  for (const controller of controllers.splice(0)) controller.dispose()
  vi.useRealTimers()
})

function setup() {
  const fixture = createSampleReads()
  const controller = createProjectController(fixture.getSnapshot().reader)
  controllers.push(controller)
  return { fixture, controller }
}

function until(controller: ProjectController, predicate: (snapshot: ProjectSnapshot) => boolean) {
  if (predicate(controller.getSnapshot())) return Promise.resolve()
  return new Promise<void>(resolve => {
    const unsubscribe = controller.subscribe(() => {
      if (!predicate(controller.getSnapshot())) return
      unsubscribe()
      resolve()
    })
  })
}

describe('project page recovery', () => {
  it('a failed second page never becomes an empty project', async () => {
    const { fixture, controller } = setup()
    controller.setDisplayed([projectA.id, projectB.id])
    controller.select(projectB.id)
    controller.setVisible(true)
    await until(controller, snapshot => snapshot.pages.get(projectB.id)?.tree != null)
    const last = controller.getSnapshot().pages.get(projectB.id)!
    const lastCompleteTree = last.tree

    fixture.run('move')
    await controller.refresh()
    const afterPageFailure = controller.getSnapshot().pages.get(projectB.id)!
    expect(afterPageFailure.tree).toEqual(lastCompleteTree)
    expect(afterPageFailure.updatedAt).toBe(last.updatedAt)
    expect(afterPageFailure.error).toMatch(/sample/i)
    expect(controller.getSnapshot().selectedProject).toBe(projectB.id)
    await controller.retry(projectB.id)
    expect(controller.getSnapshot().pages.get(projectB.id)?.tree?.byId.has(sampleIssueIds.migrateEndpoints)).toBe(true)
    expect(controller.getSnapshot().pages.get(projectA.id)?.tree?.byId.has(sampleIssueIds.migrateEndpoints)).toBe(false)

    const fresh = setup()
    fresh.fixture.run('move')
    fresh.controller.setDisplayed([projectB.id])
    fresh.controller.setVisible(true)
    await until(fresh.controller, snapshot => !!snapshot.pages.get(projectB.id)?.error)
    const firstFailure = fresh.controller.getSnapshot().pages.get(projectB.id)!
    expect(firstFailure.retryProject).toBe(projectB.id)
    expect(firstFailure.tree).toBeNull()
    expect(firstFailure.updatedAt).toBeNull()

    fixture.run('deny')
    await controller.retry(projectB.id)
    const afterDenied = controller.getSnapshot().pages.get(projectB.id) ?? { tree: null }
    expect(afterDenied.tree).toBeNull()
    expect(controller.getSnapshot().pages.size).toBe(0)
    expect(controller.getSnapshot().denied).toBe(true)
    expect(controller.getSnapshot().catalog).toBeNull()
  })

  it('reads nothing when hidden and refreshes once at five minutes while visible and unfocused', async () => {
    vi.useFakeTimers()
    const { fixture, controller } = setup()
    controller.setDisplayed([projectA.id])
    await vi.advanceTimersByTimeAsync(300_000)
    const readsWhileHidden = fixture.getSnapshot().counts.total
    expect(readsWhileHidden).toBe(0)

    controller.setVisible(true)
    await until(controller, snapshot => snapshot.pages.get(projectA.id)?.tree != null)
    const baseline = fixture.getSnapshot().counts
    await vi.advanceTimersByTimeAsync(299_999)
    expect(fixture.getSnapshot().counts).toBe(baseline)
    await vi.advanceTimersByTimeAsync(1)
    expect(fixture.getSnapshot().counts.catalog).toBe(baseline.catalog * 2)
    expect(fixture.getSnapshot().counts.projects).toBe(baseline.projects * 2)
    controller.setVisible(false)
    const after = fixture.getSnapshot().counts
    await vi.advanceTimersByTimeAsync(300_000)
    expect(fixture.getSnapshot().counts).toBe(after)
  })

  it('shares in-flight requests through inclusion changes and keeps other displays usable', async () => {
    const { fixture, controller } = setup()
    const input = fixture.getSnapshot().reader
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    const read = vi.fn<Reader['read']>(async (request, signal) => {
      if (request.operation === 'list_issues' && 'project' in request.args && request.args.project === projectA.id) await gate
      return input.read(request, signal)
    })
    controller.switchReader({ ...input, read })
    controller.setDisplayed([projectA.id, projectB.id])
    controller.setVisible(true)
    await until(controller, snapshot => snapshot.pages.get(projectB.id)?.tree != null)
    expect(controller.getSnapshot().pages.get(projectA.id)?.loading).toBe(true)
    controller.setDisplayed([projectB.id])
    expect(controller.getSnapshot().pages.has(projectA.id)).toBe(false)
    controller.setDisplayed([projectA.id, projectB.id, projectA.id, 'unknown'])
    expect(read.mock.calls.filter(([request]) => request.operation === 'list_issues' && 'project' in request.args && request.args.project === projectA.id)).toHaveLength(1)
    release()
    await until(controller, snapshot => snapshot.pages.get(projectA.id)?.tree != null)
  })

  it('stops requesting pages when a pending project is removed from the display', async () => {
    const { fixture, controller } = setup()
    const input = fixture.getSnapshot().reader
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    let start!: () => void
    const started = new Promise<void>(resolve => { start = resolve })
    const read = vi.fn<Reader['read']>(async (request, signal) => {
      const answer = await input.read(request, signal)
      if (request.operation === 'list_issues' && 'project' in request.args && request.args.project === projectA.id && !request.args.cursor) {
        start()
        await gate
      }
      return answer
    })
    controller.switchReader({ ...input, read })
    controller.setDisplayed([projectA.id])
    controller.setVisible(true)
    const pending = controller.refresh()
    await started
    controller.setDisplayed([projectB.id])
    release()
    await pending
    await until(controller, snapshot => snapshot.pages.get(projectB.id)?.tree != null)
    const removed = read.mock.calls.filter(([request]) =>
      request.operation === 'list_issues' && 'project' in request.args && request.args.project === projectA.id)
    expect(removed).toHaveLength(1)
    expect(controller.getSnapshot().pages.has(projectA.id)).toBe(false)

    controller.setDisplayed([projectA.id, projectB.id])
    await until(controller, snapshot => snapshot.pages.get(projectA.id)?.tree != null)
    const starts = read.mock.calls.filter(([request]) => request.operation === 'list_issues'
      && 'project' in request.args && request.args.project === projectA.id && !request.args.cursor)
    expect(starts).toHaveLength(2)
  })

  it('loads a newly included project after the concurrent catalog refresh fails', async () => {
    const { fixture, controller } = setup()
    const input = fixture.getSnapshot().reader
    let failCatalog!: (error: Error) => void
    const gate = new Promise<never>((_, reject) => { failCatalog = reject })
    let delay = false
    const read: Reader['read'] = (request, signal) => {
      if (delay && request.operation === 'list_projects') return gate
      return input.read(request, signal)
    }
    controller.switchReader({ ...input, read })
    controller.setDisplayed([projectA.id])
    controller.setVisible(true)
    await controller.refresh()
    const previous = controller.getSnapshot()

    delay = true
    const refreshing = controller.refresh()
    controller.setDisplayed([projectA.id, projectB.id])
    expect(controller.getSnapshot().catalogLoading).toBe(true)
    failCatalog(new Error('Catalog temporarily unavailable'))
    await refreshing

    const recovered = controller.getSnapshot()
    expect(recovered.catalog).toBe(previous.catalog)
    expect(recovered.catalogError).toBe('Catalog temporarily unavailable')
    expect(recovered.pages.get(projectA.id)).toBe(previous.pages.get(projectA.id))
    expect(recovered.pages.get(projectB.id)?.tree?.byId.has(sampleIssueIds.otherTen)).toBe(true)
  })

  it('clears retained data if a pending assignment denies access after a catalog failure', async () => {
    const { fixture, controller } = setup()
    const input = fixture.getSnapshot().reader
    let failProjects!: (error: Error) => void
    const projects = new Promise<never>((_, reject) => { failProjects = reject })
    let denyAssignment!: (error: Error) => void
    const assignment = new Promise<never>((_, reject) => { denyAssignment = reject })
    let start!: () => void
    const started = new Promise<void>(resolve => { start = resolve })
    let delay = false
    const read: Reader['read'] = (request, signal) => {
      if (delay && request.operation === 'list_projects') return projects
      if (delay && request.operation === 'list_issues' && 'assignee' in request.args) {
        start()
        return assignment
      }
      return input.read(request, signal)
    }
    controller.switchReader({ ...input, read })
    controller.setDisplayed([projectA.id])
    controller.setVisible(true)
    await controller.refresh()
    expect(controller.getSnapshot().pages.get(projectA.id)?.tree).toBeTruthy()

    delay = true
    const refreshing = controller.refresh()
    await started
    failProjects(new LinearReadError('transient', 'Catalog temporarily unavailable'))
    // Let the catalog rejection reach the controller before the assignment responds.
    await new Promise<void>(resolve => { setTimeout(resolve, 0) })
    denyAssignment(new LinearReadError('denied', 'Sample Linear access was lost.'))
    await refreshing

    expect(controller.getSnapshot()).toMatchObject({
      denied: true,
      catalog: null,
      catalogError: 'Sample Linear access was lost.',
    })
    expect(controller.getSnapshot().pages.size).toBe(0)
  })

  it('discards obsolete replies and scopes selection to the verified account', async () => {
    const { fixture, controller } = setup()
    const input = fixture.getSnapshot().reader
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    const read = vi.fn<Reader['read']>(async (request, signal) => {
      if (request.operation === 'list_issues' && 'project' in request.args) {
        await gate
        throw new Error('Obsolete failure')
      }
      return input.read(request, signal)
    })
    controller.switchReader({ ...input, read })
    controller.setDisplayed([projectA.id])
    controller.select(projectA.id)
    controller.setVisible(true)
    await until(controller, snapshot => snapshot.pages.get(projectA.id)?.loading === true)
    fixture.run('account')
    controller.switchReader(fixture.getSnapshot().reader)
    controller.setDisplayed([switchedProjects[0].id])
    release()
    await until(controller, snapshot => snapshot.pages.get(switchedProjects[0].id)?.tree != null)
    expect(controller.getSnapshot().selectedProject).toBeNull()
    expect(controller.getSnapshot().pages.has(projectA.id)).toBe(false)
    expect(controller.getSnapshot().denied).toBe(false)
  })

  it('shares the initial catalog and supersedes a stale tree on manual refresh', async () => {
    const { fixture, controller } = setup()
    const input = fixture.getSnapshot().reader
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    let issueRead = 0
    const read = vi.fn<Reader['read']>(async (request, signal) => {
      if (request.operation === 'list_issues' && 'project' in request.args && !request.args.cursor) {
        if (++issueRead === 1) {
          await gate
          throw new Error('Obsolete project failure')
        }
      }
      return input.read(request, signal)
    })
    controller.switchReader({ ...input, read })
    controller.setDisplayed([projectA.id])
    controller.setVisible(true)
    const initial = controller.refresh()
    expect(controller.refresh()).toBe(initial)
    await until(controller, snapshot => snapshot.pages.get(projectA.id)?.loading === true)
    await Promise.resolve()
    await controller.refresh()
    release()
    await initial
    expect(issueRead).toBe(2)
    expect(controller.getSnapshot().pages.get(projectA.id)).toMatchObject({ error: null, loading: false })
    expect(controller.getSnapshot().pages.get(projectA.id)?.tree?.byId.has(sampleIssueIds.migrateEndpoints)).toBe(true)
  })

  it('does not follow a continuation from a read that finishes after being hidden', async () => {
    const { fixture, controller } = setup()
    const input = fixture.getSnapshot().reader
    let release!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    const read = vi.fn<Reader['read']>(async (request, signal) => {
      const answer = await input.read(request, signal)
      if (request.operation === 'list_issues' && 'project' in request.args) await gate
      return answer
    })
    controller.switchReader({ ...input, read })
    controller.setDisplayed([projectA.id])
    controller.setVisible(true)
    const pending = controller.refresh()
    await until(controller, snapshot => snapshot.pages.get(projectA.id)?.loading === true)
    await Promise.resolve()
    controller.setVisible(false)
    const cold = fixture.getSnapshot().counts.total
    release()
    await pending
    expect(fixture.getSnapshot().counts.total).toBe(cold)
    expect(controller.getSnapshot().pages.get(projectA.id)).toMatchObject({ tree: null, loading: false })
  })

  it('publishes the delayed insertion and resets the fixture, including its read counts', async () => {
    vi.useFakeTimers()
    const { fixture, controller } = setup()
    const notify = vi.fn()
    const unsubscribe = fixture.subscribe(notify)
    const initial = fixture.getSnapshot()
    fixture.run('insert')
    expect(fixture.getSnapshot().revision).toBe(initial.revision + 1)
    controller.setDisplayed([projectA.id])
    controller.setVisible(true)
    await until(controller, snapshot => snapshot.pages.get(projectA.id)?.tree != null)
    expect(controller.getSnapshot().pages.get(projectA.id)?.tree?.byId.has(sampleIssueIds.delayed)).toBe(false)
    await vi.advanceTimersByTimeAsync(450)
    expect(fixture.getSnapshot().revision).toBe(initial.revision + 2)
    await controller.refresh()
    const children = controller.getSnapshot().pages.get(projectA.id)?.tree?.byId.get(sampleIssueIds.reportingPipeline)?.children
    expect(children?.slice(0, 2).map(branch => branch.issue.key)).toEqual(['ENG-9', 'ENG-10'])
    fixture.run('reset')
    expect(fixture.getSnapshot().reader).not.toBe(initial.reader)
    expect(fixture.getSnapshot().counts.total).toBe(0)
    expect(notify).toHaveBeenCalled()
    unsubscribe()
  })
})

it('keeps the original refresh deadline across brief returns and catches up once after a longer absence', async () => {
  vi.useFakeTimers()
  const { fixture, controller } = setup()
  controller.setDisplayed([projectA.id])
  controller.setVisible(true)
  await controller.refresh()
  const first = fixture.getSnapshot().counts.total
  controller.setVisible(false)
  await vi.advanceTimersByTimeAsync(295_000)
  controller.setVisible(true)
  await vi.advanceTimersByTimeAsync(4_999)
  expect(fixture.getSnapshot().counts.total).toBe(first)
  await vi.advanceTimersByTimeAsync(1)
  expect(fixture.getSnapshot().counts.total).toBe(first * 2)
  controller.setVisible(false)
  await vi.advanceTimersByTimeAsync(900_000)
  expect(fixture.getSnapshot().counts.total).toBe(first * 2)
  controller.setVisible(true)
  await controller.refresh()
  expect(fixture.getSnapshot().counts.total).toBe(first * 3)
})
