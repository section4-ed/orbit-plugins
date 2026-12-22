import {
  isIssueKey, isIssueNumber, isRecord, isUuid, parseCatalogProject, parseDescription,
  parseExactIssueMatch, parseIssue, parseIssueMatch, parseIssueProject, parsePage, parseProject,
} from './parse'
import { validateRequest } from './profile'
import { projectTree } from './tree'
import type { ProjectTree } from './tree'
import type { Catalog, Identity, IssueMatch, Page, Project, ReadRequest } from './types'

/** A transport bound to one verified workspace and user for its lifetime. */
export interface Reader {
  readonly identity: Readonly<Identity>
  read(request: ReadRequest, signal: AbortSignal): Promise<unknown>
}

export class LinearReadError extends Error {
  constructor(readonly kind: 'denied' | 'unavailable' | 'transient' | 'missing', message: string) {
    super(message)
    this.name = 'LinearReadError'
  }
}

export type IssueDetail = {
  issue: IssueMatch
  project: Project | null
  parent: string | null
  description: string
}

export type { ProjectTree } from './tree'

export const issueFields = ['id', 'uuid', 'title', 'projectId', 'parentId', 'url', 'status', 'statusType', 'archivedAt']
const matchFields = ['id', 'uuid', 'title', 'projectId', 'url', 'status', 'statusType', 'archivedAt']
const pageLimit = 200

async function read(reader: Reader, request: ReadRequest, signal: AbortSignal): Promise<unknown> {
  signal.throwIfAborted()
  try {
    const data = await reader.read(validateRequest(request), signal)
    signal.throwIfAborted()
    return data
  } catch (error) {
    signal.throwIfAborted()
    throw error
  }
}

async function allPages<T>(
  reader: Reader, signal: AbortSignal, field: 'projects' | 'issues',
  request: (cursor: string | null) => ReadRequest, parse: (row: unknown) => T, progress?: (count: number) => void,
): Promise<T[]> {
  const rows: T[] = []
  const cursors = new Set<string>()
  let cursor: string | null = null
  for (let page = 0; page < pageLimit; page++) {
    const result: Page<T> = parsePage(await read(reader, request(cursor), signal), field, parse)
    for (const row of result.rows) rows.push(row)
    progress?.(rows.length)
    cursor = result.nextCursor
    if (cursor === null) return rows
    if (cursors.has(cursor)) throw new Error(`Linear repeated a page of ${field}.`)
    cursors.add(cursor)
  }
  throw new Error(`Linear returned too many pages of ${field} to verify the complete result.`)
}

/** Rows have been normalized by the L1 parsers, including a stable field order. */
export function distinct<T extends { id: string; key: string }>(rows: T[]): T[] {
  const ids = new Map<string, T>()
  const keys = new Set<string>()
  for (const row of rows) {
    const previous = ids.get(row.id)
    if (previous && JSON.stringify(previous) === JSON.stringify(row)) continue
    if (previous || keys.has(row.key)) throw new Error('Linear returned conflicting rows.')
    ids.set(row.id, row)
    keys.add(row.key)
  }
  return [...ids.values()]
}

async function assignedProjects(reader: Reader, signal: AbortSignal): Promise<Set<string | null> | undefined> {
  try {
    const ids = await allPages(reader, signal, 'issues', cursor => ({
      operation: 'list_issues',
      args: { assignee: 'me', fields: ['projectId'], includeArchived: false, limit: 250, ...(cursor && { cursor }) },
    }), parseIssueProject)
    return new Set(ids)
  } catch (error) {
    signal.throwIfAborted()
    if (error instanceof LinearReadError && error.kind === 'denied') throw error
    return undefined
  }
}

export async function loadCatalog(reader: Reader, signal: AbortSignal, progress?: (count: number) => void): Promise<Catalog> {
  const siblings = new AbortController()
  const sharedSignal = AbortSignal.any([signal, siblings.signal])
  const listed: Promise<{ rows: Project[] } | { error: unknown }> = allPages(reader, sharedSignal, 'projects', cursor => ({
    operation: 'list_projects',
    args: { fields: ['id', 'uuid', 'name', 'lead', 'members'], includeArchived: false, ...(cursor && { cursor }) },
  }), row => parseCatalogProject(row, reader.identity.userId), progress).then(rows => ({ rows }), error => {
    sharedSignal.throwIfAborted()
    if (error instanceof LinearReadError && error.kind === 'denied') throw error
    // Assignment access can still be denied after a transient project-list failure.
    return { error }
  })
  const [projects, assigned] = await Promise.all([
    listed,
    assignedProjects(reader, sharedSignal),
  ]).finally(() => siblings.abort())
  signal.throwIfAborted()
  if ('error' in projects) throw projects.error
  return {
    identity: reader.identity,
    assignmentsAvailable: assigned !== undefined,
    projects: distinct(projects.rows).map(({ mine, ...project }) => {
      if (mine === true || assigned?.has(project.id)) return { ...project, mine: true }
      if (assigned && mine === false) return { ...project, mine: false }
      return project
    }),
  }
}

export async function loadProject(reader: Reader, id: string, signal: AbortSignal): Promise<ProjectTree> {
  if (!isUuid(id)) throw new Error('Invalid Linear project.')
  const project = id.toLowerCase()
  const issues = await allPages(reader, signal, 'issues', cursor => ({
    operation: 'list_issues',
    args: { project, fields: issueFields, includeArchived: false, ...(cursor && { cursor }) },
  }), row => parseIssue(row, reader.identity, project))
  return projectTree(distinct(issues))
}

export async function lookup(reader: Reader, number: string, signal: AbortSignal): Promise<IssueMatch[]> {
  if (!isIssueNumber(number)) throw new Error('Invalid Linear issue number.')
  const rows = await allPages(reader, signal, 'issues', cursor => ({
    operation: 'list_issues',
    args: { query: number, fields: matchFields, includeArchived: false, ...(cursor && { cursor }) },
  }), row => parseIssueMatch(row, number, reader.identity))
  return distinct(rows.filter(row => row !== null))
}

export async function resolve(reader: Reader, ids: string[], signal: AbortSignal): Promise<IssueMatch[]> {
  signal.throwIfAborted()
  if (!ids.every(isUuid)) throw new Error('Invalid Linear issue UUID.')
  const unique = [...new Set(ids.map(id => id.toLowerCase()))]
  const matches: IssueMatch[] = []
  for (let offset = 0; offset < unique.length; offset += 4) {
    const batch = await Promise.all(unique.slice(offset, offset + 4).map(async id => {
      try {
        const row = await read(reader, { operation: 'get_issue', args: { id, fields: matchFields } }, signal)
        if (row === null) return null
        if (!isRecord(row) || !isUuid(row.uuid) || row.uuid.toLowerCase() !== id) {
          throw new Error('Linear returned a different issue.')
        }
        return parseExactIssueMatch(row, id, reader.identity)
      } catch (error) {
        signal.throwIfAborted()
        if (error instanceof LinearReadError && error.kind === 'missing') return null
        throw error
      }
    }))
    matches.push(...batch.filter(match => match !== null))
  }
  return distinct(matches)
}

export async function loadIssueDetail(reader: Reader, id: string, signal: AbortSignal): Promise<IssueDetail> {
  if (!isUuid(id)) throw new Error('Invalid Linear issue UUID.')
  const fields = [...issueFields, 'description', 'project', 'relations', 'attachments']
  const row = await read(reader, { operation: 'get_issue', args: { id: id.toLowerCase(), fields } }, signal)
  const issue = parseExactIssueMatch(row, id, reader.identity)
  if (!issue) throw new Error('Could not verify this Linear issue.')
  const description = parseDescription(row)
  const rawParent = isRecord(row) ? row.parentId : undefined
  const parent = isUuid(rawParent) ? rawParent.toLowerCase() : rawParent
  if (parent !== null && !isIssueKey(parent) && !isUuid(parent)) throw new Error('Linear returned an invalid parent issue.')
  if (issue.projectId === null) return { issue, description, parent, project: null }
  const query = isRecord(row) && typeof row.project === 'string' && row.project.trim()
  if (!query) throw new Error('Linear did not return the issue’s project.')

  // A provider can supply a complete project reference on the issue itself.
  if (row.projectKey !== undefined) {
    const project = parseProject({ uuid: issue.projectId, id: row.projectKey, name: query })
    return { issue, description, parent, project }
  }
  const projects = await allPages(reader, signal, 'projects', cursor => ({
    operation: 'list_projects',
    args: { query, fields: ['id', 'uuid', 'name'], includeArchived: false, ...(cursor && { cursor }) },
  }), parseProject)
  const project = distinct(projects).find(item => item.id === issue.projectId)
  if (!project) throw new LinearReadError('missing', 'This issue’s Linear project is no longer accessible.')
  return { issue, description, parent, project }
}
