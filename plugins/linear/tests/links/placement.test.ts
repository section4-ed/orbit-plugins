import { expect, it } from 'vitest'
import { sampleIdentity, sampleIssueIds, sampleIssues, sampleProjectIds, sampleProjects, switchedIdentity } from '../../preview/fixtures'
import { sampleLinkBook, sampleSessionRefs, sampleSessions } from '../../preview/sessions'
import { projectTree } from '../../src/data/tree'
import type { Issue, IssueMatch } from '../../src/data/types'
import { applyLinkEdit, inferLinks } from '../../src/links/book'
import { detectCandidates, inferFromTitle } from '../../src/links/candidates'
import { cardsForPage, collectMatchEvidence, place, preparePlacement } from '../../src/links/placement'
import type { FreshPage } from '../../src/links/placement'
import { visibleProjects } from '../../src/view/stack'

const reporting = sampleIssues.find(issue => issue.id === sampleIssueIds.migrateEndpoints)!
const developer = sampleIssues.find(issue => issue.id === sampleIssueIds.otherTen)!
const { reporting: pinA, developer: pinB, mobile: automaticC } = sampleProjectIds

function asIssue(issue: IssueMatch, projectId: string): Issue {
  return { ...issue, projectId, parent: null, status: issue.status ?? 'Todo' }
}

it('a waiting child moves once and its creation badge never claims a project', () => {
  const snapshot = sampleSessions(sampleIdentity, 100_000_000)
  const { reporting: root, waitingChild } = sampleSessionRefs
  const family = snapshot.families.find(family => family.root === root)!
  const createdOnly = {
    root: 'created-only', openTarget: 'created-only', activity: family.activity,
    members: [{ ...family.members[0]!, ref: 'created-only', title: 'Review endpoint changes' }],
  }
  const createdBadgeOnly = detectCandidates([createdOnly], sampleIdentity).get('created-only')!
  const unscopedRemoteLookups = inferLinks(
    { revision: 1, families: [createdOnly] }, { entries: {} },
    { identity: sampleIdentity, pinnedMatches: [], verifiedMatches: sampleIssues },
  ).lookups

  const book = sampleLinkBook(sampleIdentity)
  const before = place(snapshot, book, [...sampleIssues])
  const beforeMove = {
    waiting: before.counts.get(pinA)?.waiting,
    ...cardsForPage(pinA, before, projectTree([asIssue(reporting, pinA)])).byIssue.get(reporting.id)?.[0],
  }
  const moved = place(snapshot, book, [...sampleIssues.filter(issue => issue.id !== reporting.id), { ...reporting, projectId: pinB }])
  const failedTree = projectTree([asIssue(developer, pinB)])
  const retryingCards = cardsForPage(pinB, moved, failedTree)
  const retrying = { waiting: moved.counts.get(pinB)?.waiting, ...retryingCards.fallback[0] }
  const recoveredCards = cardsForPage(pinB, moved, projectTree([asIssue(developer, pinB), asIssue(reporting, pinB)]))
  const recovered = { waiting: moved.counts.get(pinB)?.waiting, ...recoveredCards.byIssue.get(reporting.id)?.[0] }
  const catalog = { identity: sampleIdentity, projects: [...sampleProjects] }
  const visibleIds = visibleProjects(catalog, { pins: [pinB, pinA], includeActive: true, all: false }, before)
    .map(project => project.id)

  expect(visibleIds).toEqual([pinB, pinA, automaticC])
  expect(unscopedRemoteLookups).toEqual([])
  expect(inferFromTitle('Orbit Linear view · P-TOOL-135')).toBeNull()
  expect(createdBadgeOnly.automatic).toBeNull()
  expect([beforeMove, retrying, recovered].map(s => s.waiting)).toEqual([1, 1, 1])
  expect(recovered.openTarget).toBe(waitingChild)
  expect(moved.counts.get(pinA)?.waiting ?? 0).toBe(0)
  expect(retryingCards.fallback.map(card => card.root)).toEqual([root])
  expect(retryingCards.byIssue.has(reporting.id)).toBe(false)
  expect(recoveredCards.fallback).toEqual([])
  expect(recoveredCards.byIssue.get(reporting.id)?.map(card => card.root)).toEqual([root])
  expect(recoveredCards.relatedByIssue.get(developer.id)?.some(ref => ref.family.openTarget === waitingChild)).toBe(true)
  expect(moved.byRoot.get(root)?.issue?.key).toBe('ENG-10')
})

it('rechecks an ownership conflict once for each fresh page and keeps the verified owner', () => {
  const old = { issues: [asIssue(reporting, pinA)] }
  const moved = { ...reporting, projectId: pinB, key: 'ENG-501' }
  const verified = new Map([[moved.id, moved]])
  const checked = new WeakMap<FreshPage, Set<string>>()
  expect(collectMatchEvidence([old], verified, checked)).toEqual({ matches: [moved], rechecks: [reporting.id] })
  expect(collectMatchEvidence([old], verified, checked)).toEqual({ matches: [moved], rechecks: [] })
  expect(collectMatchEvidence([{ ...old }], verified, checked)).toEqual({ matches: [moved], rechecks: [reporting.id] })
  const fresh = { issues: [asIssue(moved, pinB)] }
  expect(collectMatchEvidence([old, fresh], new Map(), new WeakMap())).toEqual({ matches: [], rechecks: [reporting.id] })
  expect(collectMatchEvidence([old], new Map([[reporting.id, null]]), checked).matches).toEqual([])
})

it('uses launch order, counts only primaries, and keeps a projectless session on Home', () => {
  const snapshot = sampleSessions(sampleIdentity, 100_000_000)
  const book = applyLinkEdit(sampleLinkBook(sampleIdentity), {
    root: sampleSessionRefs.earlier, primary: reporting.id, directProjectId: null, related: [], expectedRevision: 0,
  })!
  const standard = place(snapshot, book, [...sampleIssues])
  const reportingFamilies = standard.byProject.get(pinA)?.byIssue.get(reporting.id)
  expect(reportingFamilies?.map(family => family.root)).toEqual([sampleSessionRefs.earlier, sampleSessionRefs.reporting])
  expect(standard.counts.get(pinA)).toEqual({ waiting: 1, working: 0 })
  expect(standard.counts.get(pinB)).toEqual({ waiting: 0, working: 1 })
  const projectless = place(snapshot, book, [{ ...reporting, projectId: null }, developer])
  expect(projectless.byRoot.get(sampleSessionRefs.reporting)?.issue?.key).toBe('ENG-10')
  expect(projectless.active.has(pinA)).toBe(false)
  expect(projectless.home.map(family => family.root)).toContain(sampleSessionRefs.reporting)
  expect(place(snapshot, book, [developer]).byProject.get(pinB)?.relatedByIssue.size ?? 0).toBe(0)
})

it('excludes mismatched family identities from Home, placements, references and totals', () => {
  const snapshot = sampleSessions(sampleIdentity)
  const { reporting, direct, mobile, unlinked } = sampleSessionRefs
  const mixed = { ...snapshot, families: snapshot.families.map(family => {
    if (family.root === reporting && family.origin) {
      return { ...family, origin: { ...family.origin, identity: switchedIdentity } }
    }
    if (family.root === direct) return { ...family, evidence: { identity: switchedIdentity } }
    return family
  }) }
  const placed = place(mixed, sampleLinkBook(sampleIdentity), sampleIssues)
  expect(placed.home.map(family => family.root)).not.toContain(reporting)
  expect(placed.home.map(family => family.root)).not.toContain(direct)
  expect(placed.home.map(family => family.root)).toEqual(expect.arrayContaining([mobile, unlinked]))
  expect(placed.byRoot.has(reporting)).toBe(false)
  expect(placed.byRoot.has(direct)).toBe(false)
  expect(placed.byProject.get(pinB)?.relatedByIssue.get(developer.id)).toBeUndefined()
  expect(placed.active.has(pinA)).toBe(false)
  expect(placed.active.has(pinB)).toBe(false)
  expect(placed.active.has(automaticC)).toBe(true)
})

it('reuses resolved issues for activity only and rechecks changed linking inputs', () => {
  const sessions = sampleSessions(sampleIdentity)
  const book = sampleLinkBook(sampleIdentity)
  const prepared = preparePlacement(sessions, book, sampleIssues)
  const first = sessions.families.find(f => book.entries[f.root]?.order)!
  const root = first.members[0]!
  const updated = { ...first, activity: 'working' as const,
    members: [{ ...root, startedAt: root.startedAt + 1 }, ...first.members.slice(1)] }
  const others = sessions.families.filter(f => f !== first)
  const next = { ...sessions, families: [...others, updated] }
  expect(prepared.update(next, book)).toEqual(place(next, book, sampleIssues))
  const free = { entries: {} }
  const unlinked = preparePlacement(sessions, free, sampleIssues)
  updated.members[0]!.startedAt = Number.MAX_SAFE_INTEGER
  expect(unlinked.update(next, free)).toEqual(place(next, free, sampleIssues))
  expect(prepared.update(next, { ...book })).toBeUndefined()
  expect(prepared.update({ ...next, identity: switchedIdentity }, book)).toBeUndefined()
  expect(prepared.update({ ...sessions, families: [{ ...first, evidence: { inferenceDisabled: true } },
    ...others] }, book)).toBeUndefined()
})
