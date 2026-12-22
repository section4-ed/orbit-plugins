import { isRecord, parseIssue, parseProject } from './parse'
import { distinct } from './reader'
import { projectTree, type ProjectTree } from './tree'
import type { Catalog, Identity, IssueMatch } from './types'

export const refreshInterval = 300_000
const maxBytes = 8 * 1024 * 1024

// Orbit supplies only this verified connection's entries. Treat them as display data,
// never as evidence for automatic links, clickable Home references or a draft.
const restored = new WeakSet<IssueMatch>()
export const isRestored = (issue: IssueMatch) => restored.has(issue)

export function projectCache(identity: Identity, entries: Record<string, unknown>,
  write: (key: string, value: string | null) => void) {
  // Keep a bounded set of serialized entries for re-pinning within this view.
  // Dropping a project releases its parsed tree and React rows.
  const local = new Map<string, { value: string; bytes: number }>()
  const encoder = new TextEncoder()
  let bytes = 0
  function remove(key: string) {
    bytes -= local.get(key)?.bytes ?? 0
    local.delete(key)
  }
  function retain(key: string, value: string) {
    remove(key)
    if (value.length > maxBytes) return false
    const size = encoder.encode(value).byteLength + key.length
    if (size > maxBytes) return false
    local.set(key, { value, bytes: size })
    bytes += size
    for (const oldest of local.keys()) {
      if (bytes <= maxBytes && local.size <= 256) break
      remove(oldest)
    }
    return true
  }
  for (const [key, value] of Object.entries(entries)) {
    if (typeof value === 'string') retain(key, value)
  }
  function restore<T>(key: string, parse: (data: unknown[]) => T) {
    const value = local.get(key)?.value
    if (!value) return
    try {
      const data: unknown = JSON.parse(value)
      if (!isRecord(data) || !Array.isArray(data.rows) || typeof data.time !== 'number'
        || !Number.isSafeInteger(data.time) || data.time > Date.now() || data.time <= Date.now() - 900_000) return
      return { value: parse(data.rows), time: data.time }
    } catch {
      // Old or malformed entries are ordinary misses. Never expose part of a page.
      return
    }
  }

  return {
    projectIds: [...local.keys()].filter(key => key.startsWith('project:')).map(key => key.slice(8)),
    catalog() {
      return restore<Catalog>('catalog', rows => {
        const projects = distinct(rows.map(row => {
          if (!isRecord(row)) throw new Error('Invalid cached project')
          const project = parseProject({ uuid: row.id, id: row.key, name: row.name })
          return typeof row.mine === 'boolean' ? { ...project, mine: row.mine } : project
        }))
        return { identity, projects, assignmentsAvailable: true }
      })
    },
    page(id: string) {
      return restore('project:' + id, rows => projectTree(distinct(rows.map(row => {
        if (!isRecord(row)) throw new Error('Invalid cached issue')
        const issue = parseIssue({ ...row, uuid: row.id, id: row.key, parentId: row.parent, archivedAt: null }, identity, id)
        restored.add(issue)
        return issue
      }))))
    },
    saveCatalog(catalog: Catalog, time: number) {
      // A partial assignment result should retry on the next visit.
      write('catalog', catalog.assignmentsAvailable ? JSON.stringify({ time, rows: catalog.projects }) : null)
    },
    savePage(id: string, tree: ProjectTree, time: number) {
      const key = 'project:' + id
      const value = JSON.stringify({ time, rows: Array.from(tree.byId.values(), branch => branch.issue) })
      write(key, retain(key, value) ? value : null)
    },
    forget(id: string) {
      remove('project:' + id)
      write('project:' + id, null)
    },
  }
}

export type ProjectCache = ReturnType<typeof projectCache>
