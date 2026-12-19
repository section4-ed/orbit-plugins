import { isIssueKey } from '../data/parse'
import type { Identity } from '../data/types'
import { sameIdentity } from './types'
import type { Family, SessionRef } from './types'

export type CandidateSource = 'title' | 'message' | 'worktree' | 'branch' | 'created'
export type Candidate = { key: string; source: CandidateSource; scoped: boolean }
export type Candidates = { automatic: Candidate | null; suggestions: Candidate[] }

// Consume entire project keys and URLs, including Markdown labels, before looking for bare issues.
const REFERENCES = /(?:\[[^\]]*\]\(\s*<?)?(\b[a-z]+:\/\/|\/\/|\blinear\.app\/)|(?<![A-Z0-9])(?:P-(?:[A-Z0-9]+-)*\d+|[A-Z][A-Z0-9]*-\d+)(?![A-Z0-9])/gi
const DIRECT = /^(?:(?:can|could|would) you )?(?:please )?(?:implement|fix|review|work on)(?: (?:issue|ticket))?\s+$/i

function eligibleKey(key: string): boolean {
  return key.length <= 64 && !key.startsWith('P-') && isIssueKey(key)
}

function urlIssue(url: string) {
  const cleaned = url.replace(/[.,;:!')\]]+$/, '')
  const path = /^https:\/\/linear\.app(\/[^?#]*)/i.exec(cleaned)?.[1]
  // Reject paths whose route can change in the browser or when separators are decoded.
  if (!path || /%2f|%5c/i.test(path) || new URL(cleaned).pathname !== path) return null
  const [, workspace, resource, key] = path.split('/', 4)
  return workspace && resource === 'issue' && key ? { workspace, key: key.toUpperCase() } : null
}

function urlEnd(text: string, start: number, markdown: boolean) {
  let depth = 0
  for (let index = start; index < text.length; index++) {
    const character = text.charAt(index)
    if (/[\s<>"]/.test(character)) return index
    if (!markdown) continue
    if (character === '\\' && /[()\\]/.test(text.charAt(index + 1))) {
      index++
    } else if (character === '(') {
      depth++
    } else if (character === ')' && depth-- === 0) {
      return index
    }
  }
  return text.length
}

/** undefined accepts syntax from any workspace, null rejects every URL as evidence. */
function scan(text: string, source: CandidateSource, workspaceSlug?: string | null) {
  const tokens = new RegExp(REFERENCES)
  const found: Candidate[] = []
  let direct = false
  for (let match = tokens.exec(text); match; match = tokens.exec(text)) {
    const urlPrefix = match[1]
    let key = match[0].toUpperCase()
    if (urlPrefix) {
      const start = tokens.lastIndex - urlPrefix.length
      const label = match[0].slice(0, -urlPrefix.length)
      tokens.lastIndex = urlEnd(text, tokens.lastIndex, Boolean(label && !label.endsWith('<')))
      const issue = urlIssue(text.slice(start, tokens.lastIndex))
      if (!issue || (workspaceSlug !== undefined && issue.workspace !== workspaceSlug)) continue
      key = issue.key
    }
    if (!eligibleKey(key)) continue
    direct ||= match.index === 0 || DIRECT.test(text.slice(0, match.index))
    found.push({ key, source, scoped: Boolean(urlPrefix) })
  }
  return { found, direct }
}

function soleCandidate(candidates: Candidate[]): Candidate | null {
  const first = candidates[0]
  if (!first || candidates.some(candidate => candidate.key !== first.key)) return null
  return { ...first, scoped: candidates.some(candidate => candidate.scoped) }
}

export function inferFromTitle(title: string): string | null {
  return soleCandidate(scan(title, 'title').found)?.key ?? null
}

function candidatesFor(family: Family, identity: Identity, dedicated: boolean): Candidates {
  const { evidence, members } = family
  const root = members[0]
  if (!root || evidence?.inferenceDisabled) return { automatic: null, suggestions: [] }

  const workspace = identity.workspaceSlug
  const first = evidence?.firstInstruction
  const title = root.title.trim()
  const copied = evidence?.titleFromInstruction || title.toLowerCase() === first?.text.trim().toLowerCase()
  const titleCandidates = copied ? [] : scan(title, 'title', workspace).found
  const message = scan(first?.optedIn ? first.text.trim() : '', 'message', workspace)
  const git = evidence?.checkout
  const checkoutCandidates = [
    ...scan(git?.worktree?.name ?? '', 'worktree', workspace).found,
    ...scan(git?.branch ?? root.branch ?? '', 'branch', workspace).found,
  ]
  const strongest = titleCandidates.length ? titleCandidates : message.direct ? message.found : dedicated ? checkoutCandidates : []
  const automatic = soleCandidate(strongest)
  const suggestions = new Map<string, Candidate>()
  const scopedFamily = evidence?.identity && sameIdentity(evidence.identity, identity)

  for (const candidate of [...titleCandidates, ...message.found, ...checkoutCandidates]) {
    if (automatic?.key === candidate.key) {
      automatic.scoped ||= candidate.scoped || Boolean(scopedFamily)
    } else if (!suggestions.has(candidate.key)) {
      suggestions.set(candidate.key, candidate)
    }
  }
  for (const { created } of members) {
    for (const issue of created) {
      const key = issue.key.toUpperCase()
      const fromUrl = issue.url ? urlIssue(issue.url) : null
      if (!eligibleKey(key) || (issue.url && (fromUrl?.workspace !== workspace || fromUrl.key !== key))) continue
      if (automatic?.key !== key && !suggestions.has(key)) {
        suggestions.set(key, { key, source: 'created', scoped: Boolean(fromUrl) })
      }
    }
  }
  return { automatic, suggestions: [...suggestions.values()] }
}

export function detectCandidates(families: readonly Family[], identity: Identity): Map<SessionRef, Candidates> {
  const owners = new Map<string, Set<SessionRef>>()
  for (const { root, evidence } of families) {
    const checkout = evidence?.checkout
    for (const path of [checkout?.path, checkout?.worktree?.path]) {
      if (!path) continue
      const atPath = owners.get(path) ?? new Set<SessionRef>()
      atPath.add(root)
      owners.set(path, atPath)
    }
  }
  const result = new Map<SessionRef, Candidates>()
  for (const family of families) {
    const path = family.evidence?.checkout?.worktree?.path
    result.set(family.root, candidatesFor(family, identity, Boolean(path && owners.get(path)?.size === 1)))
  }
  return result
}
