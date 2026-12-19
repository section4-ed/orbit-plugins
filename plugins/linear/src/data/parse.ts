import type { Identity, Issue, IssueMatch, Page, Project, StatusType } from './types'

type Row = Record<string, unknown>

export function isRecord(value: unknown): value is Row {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
}

export function isIssueKey(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Z][A-Z0-9]*-\d+$/.test(value)
}

export function isIssueNumber(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 64 && !value.startsWith('P-') && (isIssueKey(value) || /^\d+$/.test(value))
}

function text(value: unknown): string | null {
  return typeof value === 'string' ? value.trim() || null : null
}

function identityId(row: unknown): string {
  if (!isRecord(row) || !isUuid(row.id)) throw new Error('Could not verify the Linear identity.')
  if (Object.hasOwn(row, 'isActive') && typeof row.isActive !== 'boolean') {
    throw new Error('Could not verify the Linear account status.')
  }
  if (row.isActive === false) throw new Error('The connected Linear account is inactive.')
  return row.id.toLowerCase()
}

export function parseIdentity(workspace: unknown, self: unknown): Identity {
  const workspaceId = identityId(workspace)
  const userId = identityId(self)
  const rawUrl = isRecord(workspace) && workspace.url
  const workspaceSlug = typeof rawUrl === 'string'
    ? /^https:\/\/linear\.app\/([a-z0-9_-]+)\/?$/i.exec(rawUrl)?.[1] ?? null
    : null
  return { workspaceId, userId, workspaceSlug }
}

export function parsePage<T>(data: unknown, field: string, row: (value: unknown) => T): Page<T> {
  const items = isRecord(data) && Object.hasOwn(data, field) && data[field]
  if (!isRecord(data) || !Array.isArray(items) || typeof data.hasNextPage !== 'boolean') {
    throw new Error(`Linear returned an incomplete page of ${field}.`)
  }
  const nextCursor = data.hasNextPage && typeof data.cursor === 'string' ? data.cursor : null
  if (data.hasNextPage && !nextCursor?.trim()) throw new Error('Linear did not provide the next page cursor.')
  return { rows: Array.from(items, row), nextCursor }
}

export function parseProject(row: unknown): Project {
  if (!isRecord(row) || !isUuid(row.uuid) || typeof row.id !== 'string' || !/^P-(?:[A-Z0-9]+-)*\d+$/.test(row.id)) {
    throw new Error('Linear returned an invalid project.')
  }
  const name = text(row.name)
  if (!name) throw new Error('Linear did not return the project name.')
  return { id: row.uuid.toLowerCase(), key: row.id, name }
}

export function parseCatalogProject(row: unknown, userId: string): Project {
  const project = parseProject(row)
  if (!isRecord(row) || !isUuid(userId)) return project
  const personId = (user: unknown) => isRecord(user) && isUuid(user.id) ? user.id.toLowerCase() : null
  const selfId = userId.toLowerCase()
  const lead = personId(row.lead)
  const members = Array.isArray(row.members) ? Array.from(row.members, personId) : null
  if (lead === selfId || members?.includes(selfId)) return { ...project, mine: true }
  if ((lead !== null || row.lead === null) && members?.every(member => member !== null)) {
    return { ...project, mine: false }
  }
  return project
}

export function parseIssueProject(row: unknown): string | null {
  if (isRecord(row) && row.projectId === null) return null
  if (!isRecord(row) || !isUuid(row.projectId)) throw new Error('Could not verify the issue’s project.')
  return row.projectId.toLowerCase()
}

function linearUrl(raw: unknown): URL | null {
  if (typeof raw !== 'string' || !/^https:\/\/linear\.app\//i.test(raw) || /[\s\\]/.test(raw)) return null
  return URL.parse(raw)
}

/** The picker can extract a key only from a URL in the verified workspace. */
export function verifyIssueUrl(raw: unknown, identity: Pick<Identity, 'workspaceSlug'>, expectedKey?: string): { key: string; url: string } | null {
  if (!identity.workspaceSlug) return null
  const url = linearUrl(raw)
  if (!url) return null
  const path = /^\/([^/]+)\/issue\/([A-Z][A-Z0-9]*-\d+)(?:\/|$)/.exec(url.pathname)
  const key = path?.[2]
  if (!key || !path || path[1] !== identity.workspaceSlug || (expectedKey !== undefined && key !== expectedKey)) return null
  return { key, url: url.href }
}

function issueId(row: Row): { id: string; key: string } {
  if (!isUuid(row.uuid) || !isIssueKey(row.id)) throw new Error('Could not verify the Linear issue identity.')
  return { id: row.uuid.toLowerCase(), key: row.id }
}

const statusTypes: readonly StatusType[] = ['triage', 'backlog', 'unstarted', 'started', 'completed', 'canceled']

function issueStatusType(value: unknown): StatusType | null {
  return statusTypes.find(status => status === value) ?? null
}

export function parseIssue(row: unknown, identity: Identity, expectedProjectId?: string): Issue {
  if (!isRecord(row)) throw new Error('Could not verify the Linear issue identity.')
  const ids = issueId(row)
  if (row.archivedAt !== null) throw new Error('Could not verify that the Linear issue is unarchived.')
  const projectId = parseIssueProject(row)
  if (!projectId || (expectedProjectId !== undefined && projectId !== expectedProjectId.toLowerCase())) {
    throw new Error('The Linear issue does not belong to the expected project.')
  }
  const parent = isUuid(row.parentId) ? row.parentId.toLowerCase() : row.parentId
  if (parent !== null && !isIssueKey(parent) && !isUuid(parent)) throw new Error('Linear returned an invalid parent issue.')
  const title = text(row.title)
  const status = text(row.status)
  if (!title || !status) throw new Error('Linear did not return the issue title and status.')
  const link = verifyIssueUrl(row.url, identity, ids.key)
  return {
    ...ids, title, projectId, parent, status,
    ...(link && { url: link.url }),
    statusType: issueStatusType(row.statusType),
  }
}

function parseMatchedIssue(row: Row, identity: Identity): IssueMatch | null {
  if (typeof row.archivedAt === 'string' && text(row.archivedAt)) return null
  if (row.archivedAt !== null) throw new Error('Could not verify that the Linear issue match is unarchived.')
  const ids = issueId(row)
  const title = text(row.title)
  if (!title) throw new Error('Linear did not return the matching issue title.')
  const projectId = parseIssueProject(row)
  const status = text(row.status)
  const link = verifyIssueUrl(row.url, identity, ids.key)
  return {
    ...ids, title, projectId,
    ...(link && { url: link.url }),
    ...(status && { status }),
    statusType: issueStatusType(row.statusType),
  }
}

/** Workspace search can return issues that mention the requested key or number. */
export function parseIssueMatch(row: unknown, number: string, identity: Identity): IssueMatch | null {
  if (!isRecord(row) || !isIssueKey(row.id)) throw new Error('Could not verify the Linear issue key.')
  if (row.id !== number && !(/^\d+$/.test(number) && row.id.endsWith('-' + number))) return null
  return parseMatchedIssue(row, identity)
}

export function parseExactIssueMatch(row: unknown, reference: string, identity: Identity): IssueMatch | null {
  if (!isRecord(row)) throw new Error('Could not verify the Linear issue identity.')
  const { id, key } = issueId(row)
  if (isUuid(reference) ? id !== reference.toLowerCase() : key !== reference) return null
  return parseMatchedIssue(row, identity)
}

/** An explicit null means the connector verified that the description is empty. */
export function parseDescription(row: unknown, kind: 'issue' | 'project' = 'issue'): string {
  if (isRecord(row) && row.description === null) return ''
  if (!isRecord(row) || typeof row.description !== 'string') {
    throw new Error(`Linear did not return the ${kind} description.`)
  }
  return row.description
}

export function parseProjectBrief(row: unknown, projectId: string, identity: Identity) {
  const project = parseProject(row)
  if (project.id !== projectId.toLowerCase()) throw new Error('Linear returned a different project.')
  const status = isRecord(row) && isRecord(row.status) && text(row.status.name)
  if (!status) throw new Error('Linear did not return the project status.')
  const url = isRecord(row) ? linearUrl(row.url) : null
  const path = url && /^\/([^/]+)\/project\/[^/]+(?:\/|$)/.exec(url.pathname)
  const verifiedUrl = url && path && path[1] === identity.workspaceSlug ? url.href : undefined
  return {
    project, status, description: parseDescription(row, 'project'),
    ...(verifiedUrl && { url: verifiedUrl }),
  }
}
