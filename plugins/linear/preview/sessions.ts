import type { Identity } from '../src/data/types'
import { applyLinkEdit, withLaunchLinks } from '../src/links/book'
import { sameIdentity } from '../src/links/types'
import type { Activity, Family, LinkBook, Member, Snapshot } from '../src/links/types'
import { sampleIdentity, sampleIssueIds, sampleIssues, sampleProjectIds, sampleProjects } from './fixtures'

export const sampleSessionRefs = {
  reporting: 'sample:codex:reporting-review',
  waitingChild: 'sample:codex:compatibility-checks',
  developer: 'sample:codex:preview-setup',
  direct: 'sample:codex:preview-experience',
  mobile: 'sample:codex:first-run-checklist',
  unlinked: 'sample:codex:dashboard-notes',
  earlier: 'sample:codex:reporting-baseline',
} as const

const minute = 60_000
const day = 24 * 60 * minute

function ticket(id: string) {
  const issue = sampleIssues.find(issue => issue.id === id)
  if (!issue) throw new Error('Missing sample issue ' + id)
  return issue
}

function project(id: string) {
  const result = sampleProjects.find(project => project.id === id)
  if (!result) throw new Error('Missing sample project ' + id)
  return result
}

function member(details: Omit<Member, 'provider' | 'checks' | 'created'> & Partial<Pick<Member, 'checks' | 'created'>>): Member {
  return { provider: 'Codex', checks: { passed: 0, total: 0 }, created: [], ...details }
}

// The installed view receives these decisions directly from Orbit.
function summarizeFamily(family: Family): Family {
  const { members } = family
  const waiting = members.find(member => member.activity === 'waiting' && member.ref === family.openTarget)
    ?? members.find(member => member.activity === 'waiting')
  if (waiting) return { ...family, activity: 'waiting', openTarget: waiting.ref }
  if (members.some(member => member.activity === 'working')) return { ...family, activity: 'working', openTarget: family.root }
  return { ...family, activity: members.some(member => member.activity === 'idle') ? 'idle' : 'earlier', openTarget: family.root }
}

function family(root: Member, children: Member[] = []): Family {
  return summarizeFamily({ root: root.ref, members: [root, ...children], activity: root.activity, openTarget: root.ref })
}

export function sampleSessions(identity: Identity, now = Date.now()): Snapshot {
  if (!sameIdentity(identity, sampleIdentity)) return { revision: 0, families: [], identity }

  const refs = sampleSessionRefs
  const { migrateEndpoints, followUp, onboardingChecklist, otherTen, reportingPipeline } = sampleIssueIds
  const review = member({
    ref: refs.reporting, title: 'ENG-10 — Review endpoint changes', activity: 'working', startedAt: now - 17 * minute,
    summary: 'Reviewing the versioned reporting endpoints and migration checklist.',
    branch: 'codex/eng-10-endpoint-review', checks: { passed: 4, total: 5 }, created: [ticket(followUp)],
  })
  const waitingChild = member({
    ref: refs.waitingChild, title: 'Verify export compatibility', activity: 'waiting', startedAt: now - 8 * minute,
    summary: 'Can I run the API compatibility checks against the sample export fixtures?',
  })
  const developer = member({
    ref: refs.developer, title: 'DES-10 — Review the preview environment setup', activity: 'idle', startedAt: now - 52 * minute,
    summary: 'Left notes on the local sample account and build cache.', branch: 'codex/des-10-preview-setup',
    checks: { passed: 3, total: 3 },
  })
  const developerProject = project(sampleProjectIds.developer)
  const direct = member({
    ref: refs.direct, title: 'Make fixture logs easier to read', activity: 'working', startedAt: now - 24 * minute,
    summary: 'Adding file paths to failures in the preview runner.', branch: 'codex/preview-runner-logs',
    checks: { passed: 6, total: 7 },
  })
  const mobile = member({
    ref: refs.mobile, title: 'MOB-12 — Check first-run checklist spacing', activity: 'working', startedAt: now - 6 * minute,
    summary: 'Checking the welcome screen and checklist at narrow widths.',
    branch: 'codex/mob-12-onboarding-checklist', checks: { passed: 2, total: 4 },
  })
  const unlinked = member({
    ref: refs.unlinked, title: 'Sketch dashboard rollout notes', activity: 'idle', startedAt: now - 36 * minute,
    summary: 'Saved the rollout outline and a list of open questions.',
  })
  const earlier = member({
    ref: refs.earlier, title: 'Measure report endpoint baselines', activity: 'earlier', startedAt: now - 3 * day,
    summary: 'Recorded current export totals and the API timing baseline.',
    branch: 'codex/report-endpoint-baselines', checks: { passed: 5, total: 5 },
  })
  return { identity, revision: 1, families: [
    {
      ...family(review, [waitingChild]),
      origin: { identity, primary: migrateEndpoints, directProjectId: null, order: review.startedAt },
      evidence: { checkout: { worktree: { name: 'eng-10-endpoint-review', path: '/sample/worktrees/eng-10-review' } } },
    },
    {
      ...family(direct),
      origin: { identity, primary: null, directProjectId: developerProject.id, order: direct.startedAt },
    },
    {
      ...family(developer),
      evidence: { checkout: { worktree: { name: ticket(otherTen).key, path: '/sample/worktrees/des-10-setup' } } },
    },
    {
      ...family(mobile),
      origin: { identity, primary: onboardingChecklist, directProjectId: null, order: mobile.startedAt },
    },
    family(unlinked),
    {
      ...family(earlier),
      origin: { identity, primary: reportingPipeline, directProjectId: null, order: earlier.startedAt },
    },
  ] }
}

export function sampleLinkBook(identity: Identity, now = Date.now()): LinkBook {
  const snapshot = sampleSessions(identity, now)
  const book = withLaunchLinks(snapshot, { identity, entries: {} })
  if (!sameIdentity(identity, sampleIdentity)) return book
  return applyLinkEdit(book, {
    root: sampleSessionRefs.reporting, primary: sampleIssueIds.migrateEndpoints, directProjectId: null,
    related: [sampleIssueIds.otherTen], expectedRevision: 0,
  })!
}

export function withSampleActivity(snapshot: Snapshot, ref: string, activity: Activity): Snapshot {
  let changed = false
  const families = snapshot.families.map(family => {
    if (!family.members.some(member => member.ref === ref && member.activity !== activity)) return family
    changed = true
    const members = family.members.map(member => member.ref === ref ? { ...member, activity } : member)
    return summarizeFamily({ ...family, members })
  })
  return changed ? { ...snapshot, families, revision: snapshot.revision + 1 } : snapshot
}
