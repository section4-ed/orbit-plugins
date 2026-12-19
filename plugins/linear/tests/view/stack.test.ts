import { expect, it } from 'vitest'
import { sampleIdentity, sampleIssues, sampleProjectIds, sampleProjects, switchedIdentity } from '../../preview/fixtures'
import { sampleLinkBook, sampleSessionRefs, sampleSessions, withSampleActivity } from '../../preview/sessions'
import { place } from '../../src/links/placement'
import { defaultStackPrefs, visibleProjects } from '../../src/view/stack'

const { reporting, developer, mobile, empty } = sampleProjectIds
const catalog = { identity: sampleIdentity, projects: [...sampleProjects] }

it('appends working and waiting projects, deduplicates a new pin, and drops idle automatic projects', () => {
  const working = sampleSessions(sampleIdentity, 100_000_000)
  const waiting = withSampleActivity(working, sampleSessionRefs.mobile, 'waiting')
  const idle = withSampleActivity(waiting, sampleSessionRefs.mobile, 'idle')
  const book = sampleLinkBook(sampleIdentity)
  const placements = [working, waiting, idle].map(snapshot => place(snapshot, book, [...sampleIssues]))
  const prefs = { ...defaultStackPrefs, pins: [developer, reporting] }
  expect(defaultStackPrefs.includeActive).toBe(true)
  expect(placements.map(placement => visibleProjects(catalog, prefs, placement).map(project => project.id)))
    .toEqual([[developer, reporting, mobile], [developer, reporting, mobile], [developer, reporting]])
  expect(placements.map(placement => placement.counts.get(mobile))).toEqual([
    { waiting: 0, working: 1 }, { waiting: 1, working: 0 }, { waiting: 0, working: 0 },
  ])
  const pinned = { ...prefs, pins: [developer, reporting, mobile, mobile] }
  expect(placements.map(placement => visibleProjects(catalog, pinned, placement).map(project => project.id)))
    .toEqual([[developer, reporting, mobile], [developer, reporting, mobile], [developer, reporting, mobile]])
})

it('orders automatic projects by name and filters inaccessible pins', () => {
  const placement = place(sampleSessions(sampleIdentity), sampleLinkBook(sampleIdentity), [...sampleIssues])
  const pins = ['missing', empty, empty]
  expect(visibleProjects(catalog, { ...defaultStackPrefs, pins }, placement).map(project => project.id))
    .toEqual([empty, developer, mobile, reporting])
  expect(visibleProjects(catalog, { ...defaultStackPrefs, pins, includeActive: false }, placement).map(project => project.id))
    .toEqual([empty])
})

it('keeps book-scoped activity out of another account’s stack', () => {
  const { identity: _, ...snapshot } = sampleSessions(sampleIdentity)
  const placement = place(snapshot, sampleLinkBook(sampleIdentity), sampleIssues)
  const otherAccount = { ...catalog, identity: switchedIdentity }
  expect(visibleProjects(otherAccount, defaultStackPrefs, placement)).toEqual([])
})
