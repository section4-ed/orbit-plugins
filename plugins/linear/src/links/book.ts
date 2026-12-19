import { isUuid } from '../data/parse'
import type { Identity, IssueMatch } from '../data/types'
import { detectCandidates } from './candidates'
import { familyMatchesIdentity, sameIdentity } from './types'
import type { LinkBook, LinkEdit, LinkEntry, SessionRef, Snapshot } from './types'

export function linkEntry(book: LinkBook, root: SessionRef): LinkEntry | undefined {
  if (Object.hasOwn(book.entries, root)) return book.entries[root]
}

function validDestinations(primary: string | null, directProjectId: string | null): boolean {
  return (primary === null || isUuid(primary)) && (directProjectId === null || isUuid(directProjectId))
    && (primary === null || directProjectId === null)
}

export function applyLinkEdit(book: LinkBook, edit: LinkEdit, order = 0): LinkBook | null {
  const { root, primary, directProjectId, related, expectedRevision } = edit
  const previous = linkEntry(book, root)
  if (!root || (previous?.revision ?? 0) !== expectedRevision || !validDestinations(primary, directProjectId)
    || !related.every(isUuid) || (!primary && !directProjectId && related.length)) return null

  const issueId = primary?.toLowerCase() ?? null
  const relatedIds = [...new Set(related.map(id => id.toLowerCase()))].filter(id => id !== issueId)
  const entry: LinkEntry = {
    primary: issueId, directProjectId: directProjectId?.toLowerCase() ?? null,
    related: relatedIds, revision: expectedRevision + 1, source: 'manual', order: previous?.order || order,
  }
  return { ...book, entries: { ...book.entries, [root]: entry } }
}

export function withLaunchLinks(snapshot: Snapshot, book: LinkBook): LinkBook {
  if (snapshot.identity && book.identity && !sameIdentity(snapshot.identity, book.identity)) return book
  const identity = book.identity ?? snapshot.identity
  if (!identity) return book
  const entries = new Map(Object.entries(book.entries))
  for (const family of snapshot.families) {
    const { root, origin } = family
    if (!origin || !familyMatchesIdentity(family, identity)) continue
    const existing = entries.get(root)
    if (existing?.source === 'manual' || (existing?.source === 'launch' && existing.order <= origin.order)) continue
    const { primary, directProjectId, order } = origin
    if (!validDestinations(primary, directProjectId) || (!primary && !directProjectId)) continue
    entries.set(root, {
      primary: primary?.toLowerCase() ?? null, directProjectId: directProjectId?.toLowerCase() ?? null,
      order, source: 'launch', related: [], revision: existing ? existing.revision + 1 : 0,
    })
  }
  return { identity, entries: Object.fromEntries(entries) }
}

type MatchEvidence = {
  identity: Identity
  /** Only rows from explicitly pinned projects belong here. */
  pinnedMatches: readonly IssueMatch[]
  /** Results of exact lookups in this identity. */
  verifiedMatches?: readonly IssueMatch[]
  /** Keys already resolved in this identity, including successful empty results. */
  settledKeys?: ReadonlySet<string>
}

function sameIssueLocation(issue: IssueMatch, other: IssueMatch | null | undefined): boolean {
  return issue.id === other?.id && issue.key === other.key && issue.projectId === other.projectId
}

function uniqueMatches(matches: readonly IssueMatch[], indexBy: 'id' | 'key') {
  const index = new Map<string, IssueMatch | null>()
  for (const match of matches) {
    const reference = match[indexBy]
    const previous = index.get(reference)
    index.set(reference, previous === undefined || sameIssueLocation(match, previous) ? match : null)
  }
  return index
}

export function inferLinks(snapshot: Snapshot, book: LinkBook, evidence: MatchEvidence): {
  book: LinkBook; lookups: string[]
} {
  const { identity, pinnedMatches, verifiedMatches = [], settledKeys } = evidence
  const scoped = book.identity && !sameIdentity(book.identity, identity) ? { identity, entries: {} } : { ...book, identity }
  if (snapshot.identity && !sameIdentity(snapshot.identity, identity)) return { book: scoped, lookups: [] }
  const launched = withLaunchLinks(snapshot, scoped)
  const verified = uniqueMatches(verifiedMatches, 'key')
  const verifiedById = uniqueMatches(verifiedMatches, 'id')
  const pinned = uniqueMatches(pinnedMatches, 'key')
  const families = snapshot.families.filter(family => familyMatchesIdentity(family, identity))
  const candidates = detectCandidates(families, identity)
  const entries = new Map(Object.entries(launched.entries))
  const lookups = new Set<string>()

  for (const family of families) {
    const { root } = family
    if (entries.has(root)) continue
    const candidate = candidates.get(root)?.automatic
    if (!candidate || candidate.source === 'created') continue
    const { key, scoped, source } = candidate
    const exact = verified.get(key)
    const settled = exact !== undefined || settledKeys?.has(key)
    const local = pinned.get(key)
    const localById = local ? verifiedById.get(local.id) : undefined
    const localAgrees = local && (exact === undefined ? !settled : sameIssueLocation(local, exact))
      && (localById === undefined || sameIssueLocation(local, localById))
    const issue = scoped && settled ? exact : localAgrees ? local : null
    if (issue) {
      entries.set(root, {
        primary: issue.id, directProjectId: null, source, related: [],
        revision: 1, order: family.members[0]?.startedAt ?? 0,
      })
    } else if (scoped && !settled) {
      lookups.add(key)
    }
  }
  return { book: { identity, entries: Object.fromEntries(entries) }, lookups: [...lookups] }
}
