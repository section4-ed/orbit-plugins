import type { ProjectTree } from '../data/tree'
import type { Identity, IssueMatch } from '../data/types'
import { linkEntry } from './book'
import { familyMatchesIdentity, sameIdentity } from './types'
import type { Family, LinkBook, SessionRef, Snapshot } from './types'

export type Counts = { waiting: number; working: number }
export type RelatedReference = { family: Family; primaryKey: string | null }
export type ProjectPlacement = {
  byIssue: Map<string, Family[]>
  direct: Family[]
  relatedByIssue: Map<string, RelatedReference[]>
  counts: Counts
}
type Destination = { family: Family; projectId: string | null; issue: IssueMatch | null }
export type Placement = {
  byProject: Map<string, ProjectPlacement>
  byRoot: Map<SessionRef, Destination>
  counts: Map<string, Counts>
  active: Set<string>
  working: Set<string>
  home: Family[]
  identity?: Identity
}

const emptyProject = (): ProjectPlacement => ({
  byIssue: new Map(), direct: [], relatedByIssue: new Map(), counts: { waiting: 0, working: 0 },
})

function append<T>(index: Map<string, T[]>, key: string, value: T) {
  const existing = index.get(key)
  if (existing) existing.push(value)
  else index.set(key, [value])
}

export function place(snapshot: Snapshot, book: LinkBook, matches: readonly IssueMatch[]): Placement {
  return preparePlacement(snapshot, book, matches).placement
}

// Reuse issue resolution and ordering for activity-only patches. A change in any
// input to automatic linking or launch receipts needs reconciliation.
export function preparePlacement(snapshot: Snapshot, book: LinkBook, matches: readonly IssueMatch[]) {
  const identity = snapshot.identity ?? book.identity
  const issues = new Map(collectMatchEvidence([{ issues: matches }], new Map(), new WeakMap())
    .matches.map(issue => [issue.id, issue]))
  const order = (family: Family) => linkEntry(book, family.root)?.order || family.members[0]?.startedAt || 0
  const compare = (a: Family, b: Family) => order(a) - order(b) || a.root.localeCompare(b.root)
  let families = snapshot.families.filter(family => !identity || familyMatchesIdentity(family, identity)).sort(compare)
  const placement = placeOrdered(identity, book, issues, families)
  return {
    placement,
    update(next: Snapshot, links: LinkBook) {
      if (links !== book || next.families.length !== families.length ||
        (identity && next.identity && !sameIdentity(identity, next.identity))) return
      const byRoot = new Map(next.families.map(f => [f.root, f]))
      const updated: Family[] = []
      let moved = false
      for (const previous of families) {
        const family = byRoot.get(previous.root)
        if (!family) return
        if (family !== previous) {
          if (linkInputs(family) !== linkInputs(previous)) return
          moved ||= order(family) !== order(previous)
        }
        updated.push(family)
      }
      if (moved) updated.sort(compare)
      families = updated
      return placeOrdered(identity, book, issues, updated)
    },
  }
}

function linkInputs(family: Family) {
  const root = family.members[0]
  return JSON.stringify([family.origin, family.evidence, root?.title, root?.branch])
}

function placeOrdered(identity: Identity | undefined, book: LinkBook, issues: Map<string, IssueMatch>, ordered: Family[]) {
  const result: Placement = {
    byProject: new Map(), byRoot: new Map(), counts: new Map(),
    active: new Set(), working: new Set(), home: [], ...(identity && { identity }),
  }
  if (identity && book.identity && !sameIdentity(identity, book.identity)) return result

  const forProject = (id: string) => {
    const project = result.byProject.get(id) ?? emptyProject()
    result.byProject.set(id, project)
    result.counts.set(id, project.counts)
    return project
  }
  for (const family of ordered) {
    const entry = linkEntry(book, family.root)
    if (result.byRoot.has(family.root)) continue
    result.home.push(family)

    const issue = entry?.primary ? issues.get(entry.primary) ?? null : null
    const direct = entry?.primary ? null : entry?.directProjectId ?? null
    const projectId = issue?.projectId ?? direct
    result.byRoot.set(family.root, { family, projectId, issue })
    if (issue || direct) {
      for (const id of new Set(entry?.related)) {
        const related = issues.get(id)
        if (id !== issue?.id && related?.projectId) {
          append(forProject(related.projectId).relatedByIssue, id, { family, primaryKey: issue?.key ?? null })
        }
      }
    }
    if (!projectId) continue
    const project = forProject(projectId)
    if (issue) append(project.byIssue, issue.id, family)
    else project.direct.push(family)
    if (family.activity === 'waiting' || family.activity === 'working') {
      project.counts[family.activity]++
      result.active.add(projectId)
      if (family.activity === 'working') result.working.add(projectId)
    }
  }
  return result
}

export function cardsForPage(projectId: string, placement: Placement, tree: ProjectTree | null):
  ProjectPlacement & { fallback: Family[] } {
  const project = placement.byProject.get(projectId) ?? emptyProject()
  const loaded = (id: string) => tree?.byId.get(id)?.issue.projectId === projectId
  const byIssue = new Map<string, Family[]>()
  const fallback: Family[] = []
  for (const [id, families] of project.byIssue) {
    if (loaded(id)) byIssue.set(id, families)
    else fallback.push(...families)
  }
  const relatedByIssue = new Map([...project.relatedByIssue].filter(([id]) => loaded(id)))
  return { ...project, byIssue, relatedByIssue, fallback }
}

export type FreshPage = { issues: readonly IssueMatch[] }
export type CheckedPages = WeakMap<FreshPage, Set<string>>

/** Page objects have stable identity until a successful refresh replaces their rows. */
export function collectMatchEvidence(pages: readonly FreshPage[], verified: ReadonlyMap<string, IssueMatch | null>,
  checked: CheckedPages): { matches: IssueMatch[]; rechecks: string[] } {
  const matches = new Map<string, IssueMatch>()
  const conflicts = new Set<string>()
  for (const { issues } of pages) {
    for (const issue of issues) {
      const previous = matches.get(issue.id)
      if (previous && previous.projectId !== issue.projectId) conflicts.add(issue.id)
      matches.set(issue.id, issue)
    }
  }
  const rechecks = new Set<string>()
  for (const page of pages) {
    for (const { id, projectId } of page.issues) {
      const exact = verified.get(id)
      const conflict = exact === undefined ? conflicts.has(id) : exact?.projectId !== projectId
      if (!conflict) continue
      const seen = checked.get(page) ?? new Set<string>()
      if (seen.has(id)) continue
      seen.add(id)
      checked.set(page, seen)
      rechecks.add(id)
    }
  }
  for (const id of conflicts) matches.delete(id)
  for (const [id, issue] of verified) {
    if (issue) matches.set(id, issue)
    else matches.delete(id)
  }
  return { matches: [...matches.values()], rechecks: [...rechecks] }
}
