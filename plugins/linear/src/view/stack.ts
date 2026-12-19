import type { Catalog, Project } from '../data/types'
import type { Placement } from '../links/placement'
import { sameIdentity } from '../links/types'

export type StackPrefs = { pins: string[]; includeActive: boolean; all: boolean }

export const defaultStackPrefs: StackPrefs = { pins: [], includeActive: true, all: false }

export function visibleProjects(catalog: Catalog, prefs: StackPrefs, placement: Placement): Project[] {
  const byId = new Map(catalog.projects.map(project => [project.id, project]))
  const pins = new Set(prefs.pins)
  const pinned = [...pins].flatMap(id => {
    const project = byId.get(id)
    return project ? [project] : []
  })
  if (!prefs.includeActive || (placement.identity && !sameIdentity(placement.identity, catalog.identity))) return pinned
  const automatic = catalog.projects.filter(project => placement.active.has(project.id) && !pins.has(project.id))
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
  return [...pinned, ...automatic]
}
