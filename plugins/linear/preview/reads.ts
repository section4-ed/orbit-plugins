import { validateRequest } from '../src/data/profile'
import { LinearReadError } from '../src/data/reader'
import type { Reader } from '../src/data/reader'
import type { ReadRequest } from '../src/data/types'
import { sampleAccount, sampleDelayedIssue, sampleIssueIds, sampleProjectIds, switchedAccount } from './fixtures'
import type { SampleAccount, SampleIssueRow } from './fixtures'

export type SampleReadEvent = 'move' | 'insert' | 'deny' | 'account' | 'reset'
type Operation = ReadRequest['operation']
type CountKind = 'catalog' | 'projects' | 'lookup' | 'resolve' | 'detail'
export type SampleReadCounts = Record<CountKind | 'total', number> & {
  byOperation: Readonly<Partial<Record<Operation, number>>>
}

export type SampleReadSnapshot = {
  reader: Reader
  account: string
  denied: boolean
  /** Scenario changes affect the data. Read counters leave the revision alone. */
  revision: number
  counts: Readonly<SampleReadCounts>
}

const emptyCounts = (): SampleReadCounts => ({
  total: 0, catalog: 0, projects: 0, lookup: 0, resolve: 0, detail: 0, byOperation: {},
})
const insertionDelay = 450

function countKind(request: ReadRequest): CountKind {
  switch (request.operation) {
    case 'get_workspace':
    case 'get_user': return 'catalog'
    case 'list_projects': return 'query' in request.args ? 'detail' : 'catalog'
    case 'list_issues':
      if ('assignee' in request.args) return 'catalog'
      return 'project' in request.args ? 'projects' : 'lookup'
    case 'get_issue': return request.args.fields.includes('description') ? 'detail' : 'resolve'
    case 'get_project':
    case 'list_comments': return 'detail'
  }
}

function page<T>(rows: T[], namespace: string, size: number, cursor?: string) {
  let start = 0
  if (cursor !== undefined) {
    start = Number(cursor.slice(namespace.length + 1))
    if (cursor !== `${namespace}:${start}` || !Number.isSafeInteger(start) || start < size || start % size !== 0) {
      throw new Error('The sample page cursor is invalid.')
    }
  }
  const end = start + size
  const hasNextPage = end < rows.length
  return { rows: rows.slice(start, end), hasNextPage, cursor: hasNextPage ? `${namespace}:${end}` : null }
}

function selectFields(row: object, fields: readonly string[]) {
  return Object.fromEntries(Object.entries(row).filter(([key]) => fields.includes(key)))
}

export function createSampleReads() {
  const listeners = new Set<() => void>()
  let account = sampleAccount
  let moved = false
  let failMovePage = false
  let inserted = false
  let insertion: ReturnType<typeof setTimeout> | undefined
  let snapshot: SampleReadSnapshot = {
    reader: bind(account), account: account.name, denied: false, revision: 0, counts: emptyCounts(),
  }

  function publish(next: SampleReadSnapshot) {
    snapshot = next
    for (const listener of listeners) listener()
  }

  function count(request: ReadRequest) {
    const { counts } = snapshot
    const operation = request.operation
    const kind = countKind(request)
    publish({
      ...snapshot,
      counts: {
        ...counts, total: counts.total + 1, [kind]: counts[kind] + 1,
        byOperation: { ...counts.byOperation, [operation]: (counts.byOperation[operation] ?? 0) + 1 },
      },
    })
  }

  function issuesFor(source: SampleAccount): readonly SampleIssueRow[] {
    if (source !== sampleAccount) return source.issues
    const rows = moved ? source.issues.map(row => row.uuid === sampleIssueIds.migrateEndpoints
      ? { ...row, projectId: sampleProjectIds.developer, parentId: null }
      : row) : source.issues
    return inserted ? [...rows, sampleDelayedIssue] : rows
  }

  function bind(source: SampleAccount): Reader {
    const reader: Reader = {
      identity: source.identity,
      async read(input, signal) {
        signal.throwIfAborted()
        const request = validateRequest(input)
        if (snapshot.reader !== reader) throw new LinearReadError('denied', 'The sample account changed.')
        count(request)
        signal.throwIfAborted()
        if (snapshot.reader !== reader || snapshot.denied) {
          throw new LinearReadError('denied', 'Sample Linear access was lost.')
        }

        switch (request.operation) {
          case 'get_workspace': return { id: source.identity.workspaceId, url: `https://linear.app/${source.identity.workspaceSlug}/` }
          case 'get_user': return { id: source.identity.userId, isActive: true }
          case 'list_projects': {
            const { fields, cursor } = request.args
            const query = request.args.query?.toLowerCase()
            const projects = source.projects.filter(row => query === undefined || row.name.toLowerCase().includes(query))
            const { rows, ...continuation } = page(projects, 'projects', 2, cursor)
            return { projects: rows.map(row => selectFields(row, fields)), ...continuation }
          }
          case 'list_issues': {
            const args = request.args
            const issues = issuesFor(source)
            if ('project' in args && args.project === sampleProjectIds.developer && args.cursor && failMovePage) {
              failMovePage = false
              throw new LinearReadError('transient', 'A sample issue page is temporarily unavailable. Try again.')
            }
            let matches: SampleIssueRow[]
            let namespace: string
            let size = 5
            if ('project' in args) {
              matches = issues.filter(issue => issue.projectId === args.project)
              namespace = args.project
            } else if ('assignee' in args) {
              matches = issues.filter(issue => source.assigned.includes(issue.uuid))
              namespace = 'assigned'
              size = 1
            } else {
              const { query } = args
              matches = issues.filter(issue => issue.id === query || issue.id.endsWith(`-${query}`))
              namespace = query
              size = 1
            }
            const { rows, ...continuation } = page(matches, namespace, size, args.cursor)
            return { issues: rows.map(row => selectFields(row, args.fields)), ...continuation }
          }
          case 'get_issue': {
            const { id, fields } = request.args
            const issue = issuesFor(source).find(row => row.uuid === id || row.id === id)
            if (!issue) return null
            const project = source.projects.find(row => row.uuid === issue.projectId)?.name ?? null
            return selectFields({ ...issue, project }, fields)
          }
          case 'get_project': {
            const project = source.projects.find(row => row.uuid === request.args.query)
            if (!project) throw new LinearReadError('missing', 'The sample project is unavailable.')
            return request.args.includeMilestones ? { ...project, milestones: [] } : project
          }
          case 'list_comments': return { comments: [], hasNextPage: false }
        }
      },
    }
    return reader
  }

  function reset(next: SampleAccount) {
    clearTimeout(insertion)
    insertion = undefined
    moved = false
    failMovePage = false
    inserted = false
    account = next
    publish({
      reader: bind(account), account: account.name, denied: false,
      revision: snapshot.revision + 1, counts: emptyCounts(),
    })
  }

  function run(event: SampleReadEvent) {
    switch (event) {
      case 'account': reset(account === sampleAccount ? switchedAccount : sampleAccount); return
      case 'reset': reset(sampleAccount); return
      case 'deny':
        clearTimeout(insertion)
        insertion = undefined
        publish({ ...snapshot, denied: true, revision: snapshot.revision + 1 })
        return
      case 'move':
        if (account !== sampleAccount || snapshot.denied) return
        moved = true
        failMovePage = true
        break
      case 'insert':
        if (account !== sampleAccount || snapshot.denied || inserted || insertion !== undefined) return
        insertion = setTimeout(() => {
          insertion = undefined
          inserted = true
          publish({ ...snapshot, revision: snapshot.revision + 1 })
        }, insertionDelay)
        break
    }
    publish({ ...snapshot, revision: snapshot.revision + 1 })
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    run,
  }
}
