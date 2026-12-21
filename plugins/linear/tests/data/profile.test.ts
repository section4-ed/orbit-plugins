import { expect, it } from 'vitest'
import manifest from '../../manifest.json'
import profile from '../../profiles/provider-reads.json'
import { parseIdentity } from '../../src/data/parse'
import { validateRequest } from '../../src/data/profile'
import { issueId, missingUserId, projectId, workspace } from '../fixtures/pages'

it('Linear declares exactly seven reads and rejects unverified identities', () => {
  expect(manifest.id).toBe('linear-for-orbit')
  expect(manifest.contributes.tabs).toEqual([{ id: 'linear', label: 'Linear' }])
  expect(manifest.grants).toEqual(['sessions.cardData', 'sessions.interactive', 'connectors.read:provider-reads'])
  expect(manifest.contributes['home.sessionActions']).toEqual([{id:'link-to-linear', label:'Link to Linear'}])
  expect(manifest.orbitApi).toBe('0.0.2')
  expect(manifest).not.toHaveProperty('optional')
  expect(profile.operations.map(op => op.name).sort()).toEqual([
    'get_issue', 'get_project', 'get_user', 'get_workspace', 'list_comments', 'list_issues', 'list_projects'
  ])
  expect(() => parseIdentity(workspace, missingUserId)).toThrow()
  expect(() => validateRequest({ operation: 'get_user', args: { query: 'another user' } })).toThrow()
})

const issueFields = ['id', 'uuid', 'title', 'projectId', 'parentId', 'url', 'status', 'statusType', 'archivedAt']
const matchFields = ['id', 'uuid', 'title', 'projectId', 'url', 'status', 'statusType', 'archivedAt']

it.each([
  { operation: 'get_workspace', args: {} },
  { operation: 'get_user', args: { query: 'me' } },
  { operation: 'list_projects', args: { fields: ['id', 'uuid', 'name', 'lead', 'members'], includeArchived: false, cursor: 'next' } },
  { operation: 'list_projects', args: { query: 'Harbor signage', fields: ['id', 'uuid', 'name'], includeArchived: false } },
  { operation: 'get_project', args: { query: projectId, includeMilestones: true } },
  { operation: 'get_project', args: { query: projectId, includeMilestones: false } },
  { operation: 'list_issues', args: { project: projectId, fields: issueFields, includeArchived: false } },
  { operation: 'list_issues', args: { assignee: 'me', fields: ['projectId'], includeArchived: false, limit: 250 } },
  { operation: 'list_issues', args: { query: 'DOCK-10', fields: matchFields, includeArchived: false } },
  { operation: 'list_issues', args: { query: '10', fields: matchFields, includeArchived: false } },
  { operation: 'get_issue', args: { id: issueId, fields: matchFields } },
  { operation: 'get_issue', args: { id: 'DOCK-10', fields: matchFields } },
  { operation: 'get_issue', args: { id: issueId, fields: ['uuid', 'projectId', 'archivedAt'] } },
  { operation: 'get_issue', args: { id: issueId, fields: [...issueFields, 'description', 'project', 'relations', 'attachments'] } },
  { operation: 'get_issue', args: { id: 'DOCK-10', fields: [...issueFields, 'description'] } },
  { operation: 'list_comments', args: { issueId, orderBy: 'createdAt', limit: 6, cursor: 'older' } },
])('accepts the declared connector shape %#', request => {
  expect(validateRequest(request)).toEqual(request)
})

it.each([
  { operation: 'create_issue', args: {} },
  { operation: 'get_user', args: { query: 'me', fields: ['email'] } },
  { operation: 'get_workspace', args: { cursor: 'next' } },
  { operation: 'get_workspace', args: {}, token: 'fixture' },
  { operation: 'list_projects', args: { fields: ['id', 'uuid', 'name', 'lead', 'members'], includeArchived: false, query: 'extra' } },
  { operation: 'list_projects', args: { query: 'Harbor signage', fields: ['id', 'uuid', 'name'], includeArchived: true } },
  { operation: 'get_project', args: { query: 'P-DOCK-14', includeMilestones: true } },
  { operation: 'list_issues', args: { query: 'Review marker lettering', fields: matchFields, includeArchived: false } },
  { operation: 'list_issues', args: { query: 'P-DOCK-14', fields: matchFields, includeArchived: false } },
  { operation: 'list_issues', args: { query: '10', fields: matchFields, includeArchived: false, assignee: 'me' } },
  { operation: 'list_issues', args: { project: projectId, fields: issueFields.slice(1), includeArchived: false } },
  { operation: 'list_issues', args: { project: projectId, fields: issueFields, includeArchived: false, cursor: ' ' } },
  { operation: 'list_issues', args: { assignee: 'someone-else', fields: ['projectId'], includeArchived: false, limit: 250 } },
  { operation: 'get_issue', args: { id: 'DOCK-10', fields: ['uuid', 'projectId', 'archivedAt'] } },
  { operation: 'get_issue', args: { id: issueId, fields: [...matchFields, 'description'] } },
  { operation: 'list_comments', args: { issueId, orderBy: 'createdAt', limit: 7 } },
])('rejects an undeclared connector shape %#', request => {
  expect(() => validateRequest(request)).toThrow(/read/)
})

it('returns a validated request independent of changes to the caller’s arguments', () => {
  const fields = [...matchFields]
  const args = { id: 'DOCK-10', fields }
  const request = validateRequest({ operation: 'get_issue', args })
  args.id = 'OPS-1'
  fields.push('description')
  expect(request).toEqual({ operation: 'get_issue', args: { id: 'DOCK-10', fields: matchFields } })
  expect(() => validateRequest({ get operation() { return 'get_workspace' }, args: {} })).toThrow(/read/)
})
