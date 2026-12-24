import type { LinkEntry } from '../../sdk/orbit-projects-v0.0.2'
import type { Identity, IssueMatch } from '../data/types'

/** The provider's stable reference. Consumers never parse it. */
export type SessionRef = string

export type Activity = 'working' | 'waiting' | 'idle' | 'earlier'

export type Member = {
  ref: SessionRef
  title: string
  activity: Activity
  stepLine?: string
  summary: string
  provider: string
  startedAt: number
  branch?: string
  checks: { passed: number; total: number }
  created: IssueMatch[]
}

export type SessionEvidence = {
  inferenceDisabled?: boolean
  titleFromInstruction?: boolean
  firstInstruction?: { text: string; optedIn: boolean }
  checkout?: { path?: string; branch?: string; worktree?: { name: string; path: string } }
  /** Verified for this session independently of the account currently open. */
  identity?: Identity
}

export type LaunchOrigin = {
  identity: Identity
  primary: string | null
  directProjectId: string | null
  order: number
}

export type Family = {
  root: SessionRef
  /** The root comes first, followed by its children in display order. */
  members: Member[]
  activity: Activity
  openTarget: SessionRef
  waitingLabel?: string
  openLabel?: string
  stepLine?: string
  evidence?: SessionEvidence
  origin?: LaunchOrigin
}

export type Snapshot = { revision: number; families: Family[]; identity?: Identity }

export type { LinkEntry }

/** A scope-local book. A manual entry with both destinations null is an explicit unlink. */
export type LinkBook = { entries: Record<SessionRef, LinkEntry>; identity?: Identity }

/** A manual replacement against the revision shown when the editor opened. */
export type LinkEdit = Pick<LinkEntry, 'primary' | 'directProjectId' | 'related'> & {
  root: SessionRef
  expectedRevision: number
}

export function sameIdentity(a: Identity, b: Identity): boolean {
  return a.workspaceId === b.workspaceId && a.userId === b.userId
}

export function familyMatchesIdentity(family: Family, identity: Identity): boolean {
  const { evidence, origin } = family
  return (!origin || sameIdentity(origin.identity, identity))
    && (!evidence?.identity || sameIdentity(evidence.identity, identity))
}
