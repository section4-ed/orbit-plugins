import { expect, it } from 'vitest'
import { parseCatalogProject, parseDescription, parseExactIssueMatch, parseIdentity, parseIssue, parseIssueMatch, parseIssueProject, parsePage, parseProject, parseProjectBrief, verifyIssueUrl } from '../../src/data/parse'
import { issueId, issueRow, issuesPage, parentId, projectId, projectRow, self, userId, workspace, workspaceId } from '../fixtures/pages'

const identity = () => parseIdentity(workspace, self)

it('normalizes verified UUIDs and takes the workspace slug from its HTTPS URL', () => {
  expect(parseIdentity({ ...workspace, id: workspaceId.toUpperCase() }, { id: userId.toUpperCase() })).toEqual({
    workspaceId, userId, workspaceSlug: 'sample-dock',
  })
  expect(() => parseIdentity(workspace, { ...self, isActive: false })).toThrow(/inactive/i)
})

it.each(['false', null, 0, undefined])('rejects a supplied malformed account status %j', isActive => {
  expect(() => parseIdentity(workspace, { ...self, isActive })).toThrow(/account status/i)
})

it.each([
  undefined, 'http://linear.app/sample-dock', 'https://linear.app:999/sample-dock', 'https://user@linear.app/sample-dock',
  'https://linear.app.example.test/sample-dock', 'https://linear.app/sample-dock/issue/DOCK-10', 'https://linear.app/sample-dock#fragment',
])('withholds an unverified workspace slug from %s', url => {
  expect(parseIdentity({ ...workspace, url }, self).workspaceSlug).toBeNull()
})

it('validates the slice and its continuation before returning parsed rows', () => {
  const parse = (value: unknown) => parseIssue(value, identity(), projectId)
  expect(parsePage(issuesPage, 'issues', parse)).toEqual({
    rows: [{ id: issueId, key: issueRow.id, title: issueRow.title, projectId, parent: 'DOCK-2', url: issueRow.url, status: issueRow.status, statusType: 'started' }],
    nextCursor: 'sample-next',
  })
  expect(parsePage({ issues: [], hasNextPage: false, cursor: 'ignored' }, 'issues', parse)).toEqual({ rows: [], nextCursor: null })
  expect(() => parsePage({ issues: [] }, 'issues', parse)).toThrow(/page/i)
  expect(() => parsePage({ issues: [], hasNextPage: true }, 'issues', parse)).toThrow(/cursor/i)
  expect(() => parsePage({ projects: [], hasNextPage: false }, 'issues', parse)).toThrow(/page/i)
  expect(() => parsePage({ issues: [issueRow, null], hasNextPage: false }, 'issues', parse)).toThrow(/issue/i)
})

it('preserves opaque continuation cursors and rejects blank ones', () => {
  const cursor = '  sample-next=\n'
  expect(parsePage({ ...issuesPage, cursor }, 'issues', value => value).nextCursor).toBe(cursor)
  expect(() => parsePage({ ...issuesPage, cursor: ' \t\n ' }, 'issues', value => value)).toThrow(/cursor/i)
})

it('retains stable project UUID and display key with only verified membership', () => {
  const expected = { id: projectId, key: projectRow.id, name: projectRow.name }
  expect(parseProject(projectRow)).toEqual(expected)
  expect(parseCatalogProject(projectRow, userId)).toEqual({ ...expected, mine: true })
  expect(parseCatalogProject({ ...projectRow, lead: null, members: undefined }, userId)).toEqual(expected)
  expect(() => parseProject({ ...projectRow, uuid: projectRow.id })).toThrow(/project/i)
})

it.each([
  { lead: {}, members: [] },
  { lead: null, members: [null] },
  { lead: { id: 'invalid' }, members: [{ id: workspaceId }] },
])('leaves membership unknown when no valid evidence settles it %j', membership => {
  expect(parseCatalogProject({ ...projectRow, ...membership }, userId)).not.toHaveProperty('mine')
})

it('sets negative membership only when both lead and members are verified', () => {
  expect(parseCatalogProject({ ...projectRow, lead: null, members: [] }, userId).mine).toBe(false)
  const anotherUser = { id: workspaceId }
  expect(parseCatalogProject({ ...projectRow, lead: anotherUser, members: [anotherUser] }, userId).mine).toBe(false)
})

it('keeps positive membership verified when other evidence is incomplete', () => {
  expect(parseCatalogProject({ ...projectRow, members: [null] }, userId).mine).toBe(true)
  expect(parseCatalogProject({ ...projectRow, lead: {}, members: [{ id: userId.toUpperCase() }] }, userId).mine).toBe(true)
})

it('requires active issue information and validates the parent and project references', () => {
  expect(parseIssue({ ...issueRow, parentId: parentId.toUpperCase() }, identity()).parent).toBe(parentId)
  expect(() => parseIssue({ ...issueRow, archivedAt: undefined }, identity())).toThrow(/archiv/i)
  expect(() => parseIssue({ ...issueRow, parentId: 'parent' }, identity())).toThrow(/parent/i)
  expect(() => parseIssue({ ...issueRow, projectId: null }, identity())).toThrow(/project/i)
  expect(() => parseIssue(issueRow, identity(), parentId)).toThrow(/project/i)
  expect(() => parseIssue({ ...issueRow, title: ' ' }, identity())).toThrow(/title/i)
})

it.each([
  'http://linear.app/sample-dock/issue/DOCK-10',
  'https://linear.app/another-space/issue/DOCK-10',
  'https://linear.app/sample-dock/issue/OPS-10',
  'https://linear.app/sample-dock/issue/DOCK-100',
  'https://linear.app/sample-dock/project/DOCK-10',
  'https://linear.app:8080/sample-dock/issue/DOCK-10',
  'https://user@linear.app/sample-dock/issue/DOCK-10',
  undefined,
])('withholds an unverified URL from issues and matches %s', url => {
  const row = { ...issueRow, url }
  const matches = [parseIssueMatch(row, '10', identity()), parseExactIssueMatch(row, issueId, identity())]
  for (const match of matches) {
    expect(match).toMatchObject({ id: issueId, key: issueRow.id })
    expect(match).not.toHaveProperty('url')
  }
  expect(parseIssue(row, identity()).url).toBeUndefined()
})

it('renders no issue link without a workspace slug', () => {
  const unverifiedSlug = parseIdentity({ id: workspaceId }, self)
  expect(parseIssueMatch(issueRow, '10', unverifiedSlug)?.url).toBeUndefined()
  expect(parseIssue(issueRow, unverifiedSlug).url).toBeUndefined()
})

it('checks exact matches and allows an explicitly projectless result', () => {
  const projectless = { ...issueRow, projectId: null }
  expect(parseIssueProject(projectless)).toBeNull()
  expect(parseIssueMatch(projectless, '10', identity())).toMatchObject({ id: issueId, key: issueRow.id, projectId: null })
  expect(parseExactIssueMatch(projectless, issueId.toUpperCase(), identity())).toMatchObject({ id: issueId, projectId: null })
  expect(parseExactIssueMatch(issueRow, 'DOCK-1', identity())).toBeNull()
  expect(parseIssueMatch(issueRow, 'OPS-10', identity())).toBeNull()
  expect(parseIssueMatch({ ...issueRow, archivedAt: '2026-12-01' }, '10', identity())).toBeNull()
  expect(() => parseIssueMatch({ ...issueRow, projectId: undefined }, '10', identity())).toThrow(/project/i)
})

it('exposes a picker key only from a verified issue URL', () => {
  expect(verifyIssueUrl(issueRow.url, identity())).toEqual({ key: issueRow.id, url: issueRow.url })
  expect(verifyIssueUrl(issueRow.url, identity(), 'DOCK-1')).toBeNull()
  expect(verifyIssueUrl('https://linear.app/sample-dock/issue/DOCK-10/../DOCK-1', identity(), 'DOCK-10')).toBeNull()
})

it('keeps full descriptions and scopes a project brief to the verified project and workspace', () => {
  const brief = {
    ...projectRow, description: 'First paragraph.\n\nSecond paragraph.',
    status: { name: 'In progress' }, url: 'https://linear.app/sample-dock/project/harbor-signage/overview',
  }
  expect(parseProjectBrief(brief, projectId, identity())).toEqual({
    project: parseProject(projectRow), status: 'In progress', description: brief.description, url: brief.url,
  })
  expect(parseProjectBrief({ ...brief, url: brief.url.replace('sample-dock', 'other-dock') }, projectId, identity()).url).toBeUndefined()
  expect(() => parseProjectBrief(brief, issueId, identity())).toThrow(/different project/i)
  expect(parseDescription({ description: null })).toBe('')
  expect(parseDescription({ description: brief.description })).toBe(brief.description)
  expect(() => parseDescription({})).toThrow(/description/i)
})
