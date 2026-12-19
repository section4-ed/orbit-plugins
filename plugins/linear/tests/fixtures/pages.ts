export const workspaceId = 'c8c3217a-3ee8-43e0-af69-716928cdb076'
export const userId = '3082e56d-eae2-450c-b08a-02822fc85b9b'
export const projectId = '9a1222e0-5957-4155-9f45-5756233c2295'
export const issueId = 'f8ac20b5-8e2d-466b-9cd5-4321354f5059'
export const parentId = 'df189f8c-93f6-4109-a276-0f00d6fc3038'

export const workspace = { id: workspaceId, url: 'https://linear.app/sample-dock/' }
export const self = { id: userId, isActive: true }
export const missingUserId = { name: 'Sample user' }
export const projectRow = {
  id: 'P-DOCK-14',
  uuid: projectId,
  name: 'Harbor signage',
  lead: { id: userId, name: 'Sample user', email: 'sample@example.test' },
  members: [],
}
export const issueRow = {
  id: 'DOCK-10',
  uuid: issueId,
  title: 'Review marker lettering',
  projectId,
  parentId: 'DOCK-2',
  url: 'https://linear.app/sample-dock/issue/DOCK-10/review-marker-lettering',
  status: 'In progress',
  statusType: 'started',
  archivedAt: null,
}
export const issuesPage = { issues: [issueRow], hasNextPage: true, cursor: 'sample-next' }
