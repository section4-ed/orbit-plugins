import { describe, expect, it, vi } from 'vitest'
import type { ReadRequest } from '../../src/data/types'
import { LinearReadError, loadCatalog, loadIssueDetail, loadProject, lookup, resolve } from '../../src/data/reader'
import { issueContext } from '../../src/orbit/context'
import type { Reader } from '../../src/data/reader'
import { createSampleReads } from '../../preview/reads'
import { sampleIssueIds, sampleProjectIds } from '../../preview/fixtures'
import { issueRow, projectId, projectRow, userId, workspaceId } from '../fixtures/pages'

const identity = { workspaceId, userId, workspaceSlug: 'sample-dock' }
const signal = new AbortController().signal
const projectPage = (issues: unknown[], next?: string) => ({ issues, hasNextPage: next !== undefined, cursor: next })
const catalogPage = (projects: unknown[], next?: string) => ({ projects, hasNextPage: next !== undefined, cursor: next })
const reader = (read: Reader['read']): Reader => ({ identity, read })
const from = (rows: unknown[]) => reader(vi.fn().mockResolvedValueOnce(rows[0]).mockResolvedValueOnce(rows[1]))

describe('bounded Linear reads', () => {
  it('follows continuations and deduplicates identical overlaps', async () => {
    const second = { ...issueRow, id: 'DOCK-2', uuid: 'df189f8c-93f6-4109-a276-0f00d6fc3038', parentId: null }
    const input = from([projectPage([issueRow], 'more'), projectPage([second, issueRow])])
    const { roots, byId } = await loadProject(input, projectId, signal)
    expect(roots[0]?.children[0]?.issue.key).toBe('DOCK-10')
    expect(byId.size).toBe(2)
    expect(input.read).toHaveBeenLastCalledWith(expect.objectContaining({ args: expect.objectContaining({ cursor: 'more' }) }), signal)
  })

  it.each([
    ['repeated cursor', projectPage([], 'more'), /repeated/i],
    ['conflicting UUID', projectPage([{ ...issueRow, title: 'Different title' }]), /conflicting/i],
    ['conflicting key', projectPage([{ ...issueRow, uuid: workspaceId }]), /conflicting/i],
    ['foreign project', projectPage([{ ...issueRow, projectId: workspaceId }]), /expected project/i],
    ['projectless issue', projectPage([{ ...issueRow, projectId: null }]), /expected project/i],
    ['missing next cursor', { issues: [], hasNextPage: true }, /cursor/i],
  ])('rejects a %s before returning a tree', async (_name, second, message) => {
    await expect(loadProject(from([projectPage([issueRow], 'more'), second]), projectId, signal)).rejects.toThrow(message)
  })

  it('combines lead, membership and assigned projects from complete pages', async () => {
    const controller = createSampleReads()
    const catalog = await loadCatalog(controller.getSnapshot().reader, signal)
    expect(catalog.assignmentsAvailable).toBe(true)
    expect(catalog.projects).toEqual([
      expect.objectContaining({ id: sampleProjectIds.reporting, name: 'Reporting infrastructure', mine: true }),
      expect.objectContaining({ id: sampleProjectIds.developer, name: 'Developer experience', mine: true }),
      expect.objectContaining({ id: sampleProjectIds.mobile, name: 'Mobile onboarding', mine: false }),
      expect.objectContaining({ id: sampleProjectIds.empty, name: 'Empty project', mine: true }),
    ])
    expect((await loadProject(controller.getSnapshot().reader, sampleProjectIds.empty, signal)).roots).toEqual([])
  })

  it('keeps compact default roots with mixed progress under expandable sample branches', async () => {
    const reader = createSampleReads().getSnapshot().reader
    const [reporting, developer] = await Promise.all([
      loadProject(reader, sampleProjectIds.reporting, signal),
      loadProject(reader, sampleProjectIds.developer, signal),
    ])
    expect(reporting.roots).toHaveLength(3)
    expect(developer.roots).toHaveLength(2)
    const descendants = [...reporting.roots, ...developer.roots].flatMap(branch => branch.children)
    expect(descendants.length).toBeGreaterThanOrEqual(20)
    expect(new Set(descendants.map(branch => branch.issue.statusType))).toEqual(new Set(['completed', 'unstarted', 'started']))
    expect(reporting.byId.get(sampleIssueIds.longKey)?.issue.url).toBeUndefined()
  })

  it('reports incomplete assignments as unavailable without exposing partial assignments', async () => {
    const notLead = { ...projectRow, id: 'P-DOCK-15', uuid: workspaceId, lead: null }
    const input = reader(vi.fn(async (request: ReadRequest) => {
      if (request.operation === 'list_projects') return catalogPage([projectRow, notLead])
      if (request.operation === 'list_issues' && 'cursor' in request.args) throw new Error('Assignment page unavailable')
      return projectPage([{ projectId: workspaceId }], 'more')
    }))
    expect(await loadCatalog(input, signal)).toMatchObject({
      assignmentsAvailable: false,
      projects: [{ id: projectId, mine: true }, { id: workspaceId }],
    })
    expect((await loadCatalog(input, signal)).projects[1]).not.toHaveProperty('mine')
  })

  it('rejects an identity denial instead of treating assignments as unavailable', async () => {
    const denied = new LinearReadError('denied', 'Access lost')
    const input = reader(vi.fn(async (request: ReadRequest) => {
      if (request.operation === 'list_projects') return catalogPage([projectRow])
      throw denied
    }))
    await expect(loadCatalog(input, signal)).rejects.toBe(denied)
  })

  it('finds a shared number and retains projectless issues for exact Home reads', async () => {
    const input = createSampleReads().getSnapshot().reader
    expect((await lookup(input, '10', signal)).map(issue => issue.key)).toEqual(['ENG-10', 'DES-10'])
    expect((await lookup(input, 'ENG-10', signal)).map(issue => issue.id)).toEqual([sampleIssueIds.migrateEndpoints])
    expect(await resolve(input, [sampleIssueIds.projectless, sampleIssueIds.projectless.toUpperCase()], signal)).toEqual([
      expect.objectContaining({ id: sampleIssueIds.projectless, projectId: null }),
    ])
  })

  it('does not allow a get_issue to substitute an unrelated issue', async () => {
    const input = reader(vi.fn().mockResolvedValue(issueRow))
    await expect(resolve(input, [projectId], signal)).rejects.toThrow(/different issue/i)
    await expect(resolve(input, ['DOCK-10'], signal)).rejects.toThrow(/invalid/i)
  })

  it('loads verified details on demand and detects a moved issue by UUID', async () => {
    const controller = createSampleReads()
    const input = controller.getSnapshot().reader
    const detail = await loadIssueDetail(input, sampleIssueIds.migrateEndpoints, signal)
    expect(detail).toMatchObject({
      issue: { key: 'ENG-10', projectId: sampleProjectIds.reporting, status: 'Ready for review' },
      description: expect.stringMatching(/^## /),
    })
    expect(await loadIssueDetail(input, sampleIssueIds.longKey, signal)).toMatchObject({ parent: sampleIssueIds.reportingPipeline })
    controller.run('move')
    expect(await resolve(input, [detail.issue.id], signal)).toMatchObject([{ projectId: sampleProjectIds.developer }])
  })

  it('rejects a reply after cancellation, without following its continuation', async () => {
    const controller = new AbortController()
    const input = reader(vi.fn(async () => {
      controller.abort()
      return projectPage([issueRow], 'never-followed')
    }))
    await expect(loadProject(input, projectId, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
    expect(input.read).toHaveBeenCalledTimes(1)
  })
})

it('uses the embedded project identity without a second provider search', async () => {
  const read = vi.fn(async () => ({ ...issueRow, description: null, project: projectRow.name, projectKey: projectRow.id }))
  const detail = await loadIssueDetail(reader(read), issueRow.uuid, signal)
  expect(detail.project).toEqual({ id: projectId, key: projectRow.id, name: projectRow.name })
  expect(read).toHaveBeenCalledTimes(1)
})

it('includes incoming blockers in issue drafts and never reverses the direction', async () => {
  const relations = [
    { type: 'blockedBy', relatedIssue: { identifier: 'DOCK-2', title: 'Sign off' } },
    { type: 'blocks', relatedIssue: { identifier: 'DOCK-3', title: 'Install' } },
  ]
  const input = from([{ ...issueRow, parentId: null, description: null, project: projectRow.name, relations }, { comments: [] }])
  const draft = await issueContext(input, projectId, issueRow.uuid, signal)
  expect(draft.context).toContain('Blocked by DOCK-2 · Sign off')
  expect(draft.context).not.toContain('DOCK-3')
})
