import { expect, it } from 'vitest'
import { sampleIdentity, sampleIssueIds, sampleIssues, sampleProjectIds, switchedIdentity } from '../../preview/fixtures'
import { sampleLinkBook, sampleSessionRefs, sampleSessions } from '../../preview/sessions'
import { applyLinkEdit, inferLinks, withLaunchLinks } from '../../src/links/book'
import type { LinkBook, Snapshot } from '../../src/links/types'

const empty: LinkBook = { entries: {} }
const reporting = sampleIssues.find(issue => issue.id === sampleIssueIds.migrateEndpoints)!
const mobile = sampleIssues.find(issue => issue.id === sampleIssueIds.onboardingChecklist)!

it('uses a verified launch UUID through a created ticket and a key rename', () => {
  const snapshot = sampleSessions(sampleIdentity, 100_000_000)
  const { book, lookups } = inferLinks(snapshot, empty, {
    identity: sampleIdentity, pinnedMatches: sampleIssues, verifiedMatches: [],
  })
  const root = sampleSessionRefs.reporting
  expect(book.entries[root]).toMatchObject({ primary: reporting.id, source: 'launch' })
  const renamed = { ...reporting, key: 'ENG-501' }
  expect(inferLinks(snapshot, book, {
    identity: sampleIdentity, pinnedMatches: [renamed], verifiedMatches: [renamed],
  }).book.entries[root]?.primary).toBe(reporting.id)
  expect(lookups).toEqual([])
})

it('keeps a manual correction and an explicit unlink ahead of the launch receipt', () => {
  const snapshot = sampleSessions(sampleIdentity, 100_000_000)
  const launched = withLaunchLinks(snapshot, empty)
  const root = sampleSessionRefs.reporting
  const moved = applyLinkEdit(launched, {
    root, primary: mobile.id, directProjectId: null, related: [reporting.id], expectedRevision: 0,
  })!
  expect(withLaunchLinks(snapshot, moved).entries[root]).toMatchObject({
    primary: mobile.id, related: [reporting.id], source: 'manual', revision: 1,
  })
  const edit = { root, primary: null, directProjectId: null, related: [], expectedRevision: 1 }
  const unlinked = applyLinkEdit(moved, edit)!
  expect(applyLinkEdit(unlinked, edit)).toBeNull()
  expect(inferLinks(snapshot, unlinked, {
    identity: sampleIdentity, pinnedMatches: sampleIssues, verifiedMatches: sampleIssues,
  }).book.entries[root]).toMatchObject({ primary: null, directProjectId: null, revision: 2 })
  expect(moved.entries[root]?.primary).toBe(mobile.id)
})

it('validates destinations and keeps at most one association to each related issue', () => {
  const edit = { root: 'test root', primary: reporting.id, directProjectId: null, expectedRevision: 0 }
  expect(applyLinkEdit(empty, { ...edit, directProjectId: sampleProjectIds.reporting, related: [] })).toBeNull()
  expect(applyLinkEdit(empty, { ...edit, primary: 'ENG-10', related: [] })).toBeNull()
  expect(applyLinkEdit(empty, { ...edit, primary: null, related: [reporting.id] })).toBeNull()
  const linked = applyLinkEdit(empty, { ...edit, related: [reporting.id, mobile.id, mobile.id.toUpperCase()] })
  expect(linked?.entries['test root']?.related).toEqual([mobile.id])
})

it('resolves unscoped keys only in pinned trees and deduplicates verified requests', () => {
  const [family] = sampleSessions(sampleIdentity, 100_000_000).families
  const root = family!.members[0]!
  const snapshot: Snapshot = {
    revision: 0,
    families: [
      { ...family!, root: 'local', members: [{ ...root, ref: 'local', title: 'ENG-10 Review' }] },
      ...['website', 'phone'].map(ref => ({
        ...family!, root: ref, members: [{ ...root, ref, title: 'https://linear.app/orbit-sample/issue/MOB-12' }],
      })),
    ].map(({ origin: _, ...family }) => family),
  }
  const evidence = { identity: sampleIdentity, pinnedMatches: [] }
  const first = inferLinks(snapshot, empty, { ...evidence, verifiedMatches: [reporting] })
  expect(first.lookups).toEqual(['MOB-12'])
  expect(first.book.entries.local).toBeUndefined()
  const second = inferLinks(snapshot, first.book, { ...evidence, pinnedMatches: [reporting], verifiedMatches: [mobile] })
  expect(second.lookups).toEqual([])
  expect(second.book.entries.local?.primary).toBe(reporting.id)
  expect(second.book.entries.website?.primary).toBe(mobile.id)
  expect(second.book.entries.phone?.primary).toBe(mobile.id)
  const duplicate = { ...reporting, id: mobile.id, projectId: mobile.projectId }
  const ambiguous = inferLinks(snapshot, empty, { ...evidence, pinnedMatches: [reporting, duplicate] })
  expect(ambiguous.book.entries.local).toBeUndefined()
})

it('keeps sample launch origins and associations scoped to the verified account', () => {
  const snapshot = sampleSessions(sampleIdentity, 100_000_000)
  const sameWorkspaceOtherUser = { ...sampleIdentity, userId: switchedIdentity.userId }
  expect(sampleSessions(switchedIdentity).families).toEqual([])
  expect(sampleSessions(sameWorkspaceOtherUser).families).toEqual([])
  expect(Object.keys(sampleLinkBook(switchedIdentity).entries)).toEqual([])
  expect(inferLinks(snapshot, sampleLinkBook(sampleIdentity), {
    identity: switchedIdentity, pinnedMatches: [reporting],
  }).book.entries).toEqual({})
  expect(withLaunchLinks({ ...snapshot, identity: switchedIdentity }, empty).entries).toEqual({})
})

it('prefers verified key ownership for scoped links and withholds conflicting unscoped links', () => {
  const { families } = sampleSessions(sampleIdentity)
  const { origin: _, evidence: _evidence, ...fixture } = families.find(family => family.root === sampleSessionRefs.reporting)!
  const root = fixture.members[0]!
  const local: Snapshot = { revision: 1, families: [
    { ...fixture, root: 'scoped', members: [{ ...root, ref: 'scoped', title: 'https://linear.app/orbit-sample/issue/ENG-10' }] },
    { ...fixture, root: 'unscoped', members: [{ ...root, ref: 'unscoped', title: 'ENG-10 endpoint review' }] },
  ] }
  const newOwner = { ...reporting, id: mobile.id, projectId: mobile.projectId }
  const evidence = { identity: sampleIdentity, pinnedMatches: [reporting] }
  const resolved = inferLinks(local, empty, { ...evidence, verifiedMatches: [newOwner] })
  expect(resolved.book.entries.scoped?.primary).toBe(newOwner.id)
  expect(resolved.book.entries.unscoped).toBeUndefined()
  expect(resolved.lookups).toEqual([])

  const ambiguous = inferLinks(local, empty, { ...evidence, verifiedMatches: [reporting, newOwner] })
  expect(ambiguous.book.entries).toEqual({})
  expect(ambiguous.lookups).toEqual([])

  const missing = inferLinks(local, empty, { ...evidence, settledKeys: new Set(['ENG-10']) })
  expect(missing.book.entries).toEqual({})
  expect(missing.lookups).toEqual([])
})
