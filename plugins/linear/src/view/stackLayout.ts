import { partKey, projectContent, type ProjectConfig, type ProjectContent, type ProjectPart } from './ProjectSection'
import type { Anchor } from './scroll'

type Project = { content: ProjectContent, first: number, end: number }
type Block = { key: string, project: Project, part?: ProjectPart, estimate: number, padding: number }
type SessionLocation = { index: number, issueId?: string, related: boolean }

export type StackSection = Omit<ProjectConfig, 'all' | 'query' | 'jump'>
export type StackJump = { projectId: string, issueId: string }

export type SectionCache = WeakMap<StackSection, ProjectContent | null>

export function stackLayout(sections: StackSection[], query: string, all: boolean, jump: StackJump | null,
  cache?: SectionCache) {
  const blocks: Block[] = []
  const keys = new Map<string, number>()
  const projects = new Map<string, Project>()
  const issues = new Map<string, number>()
  const sessions = new Map<string, SessionLocation[]>()

  for (const section of sections) {
    const id = section.project.id
    let content = cache?.get(section)
    if (content === undefined) {
      content = projectContent({ ...section, query, all, jump: jump?.projectId === id ? jump.issueId : null })
      cache?.set(section, content)
    }
    if (!content) continue
    const project = { content, first: blocks.length, end: blocks.length + content.parts.length + 1 }
    projects.set(id, project)

    function add(keyParts: string[], estimate: number, part?: ProjectPart) {
      const index = blocks.length
      const key = JSON.stringify([id, ...keyParts])
      keys.set(key, index)
      blocks.push({ key, project, estimate, ...(part && { part }),
        padding: project.content.expanded && index === project.end - 1 ? 15 : 0 })
    }

    add(['heading'], 62)
    for (const part of content.parts) {
      const index = blocks.length
      const issueId = part.kind === 'issue' ? part.row.branch.issue.id : undefined
      if (issueId !== undefined) issues.set(issueId, index)
      const cards = part.kind === 'issue' || part.kind === 'missing' ? part.parts : [part]
      let estimate = part.kind === 'session' ? 0 : 36
      for (const card of cards) {
        if (card.kind !== 'session') continue
        estimate += card.card.related ? 35 : 90
        const { root } = card.card.family
        const locations = sessions.get(root) ?? []
        locations.push({ index, ...(issueId !== undefined && { issueId }), related: !!card.card.related })
        sessions.set(root, locations)
      }
      add(partKey(part), estimate, part)
    }
  }

  function locate(anchor: Anchor): { index: number, exact: boolean } | undefined {
    const project = projects.get(anchor.projectId)
    if (anchor.ref) {
      const copies = sessions.get(anchor.ref)
      const action = copies?.find(copy => copy.related === !!anchor.related && copy.issueId === anchor.issueId
        && blocks[copy.index]!.project === project)
      if (action) return { index: action.index, exact: true }
      if (!anchor.related) {
        const primary = copies?.filter(copy => !copy.related)
        if (primary?.length === 1) return { index: primary[0]!.index, exact: true }
      }
    }
    if (anchor.issueId) {
      const issue = issues.get(anchor.issueId)
      if (issue !== undefined && (!anchor.related || blocks[issue]!.project === project)) {
        return { index: issue, exact: !anchor.ref }
      }
    }
    if (project) return { index: project.first, exact: !anchor.ref && !anchor.issueId }
  }

  return { blocks, keys, locate }
}

export type StackLayout = ReturnType<typeof stackLayout>

/** Mutable prefix sums. A measurement updates logarithmically without revisiting the stack. */
export class StackHeights {
  private readonly sums: Float64Array
  private readonly heights: Float64Array

  constructor(layout: StackLayout, measured: ReadonlyMap<string, number>) {
    this.heights = Float64Array.from(layout.blocks, block => (measured.get(block.key) ?? block.estimate) + block.padding)
    this.sums = new Float64Array(this.heights.length + 1)
    for (let i = 1; i < this.sums.length; i++) {
      this.sums[i] = this.sums[i]! + this.heights[i - 1]!
      const parent = i + (i & -i)
      if (parent < this.sums.length) this.sums[parent] = this.sums[parent]! + this.sums[i]!
    }
  }

  size(index: number) { return this.heights[index]! }

  set(index: number, height: number) {
    const delta = height - this.size(index)
    if (Math.abs(delta) < 0.05) return false
    this.heights[index] = height
    for (let i = index + 1; i < this.sums.length; i += i & -i) this.sums[i] = this.sums[i]! + delta
    return true
  }

  top(index: number) {
    let height = 0
    for (let i = index; i > 0; i -= i & -i) height += this.sums[i]!
    return height
  }

  at(offset: number) {
    let index = 0
    for (let bit = 2 ** Math.floor(Math.log2(this.heights.length || 1)); bit >= 1; bit /= 2) {
      const next = index + bit
      if (next < this.sums.length && this.sums[next]! <= offset) {
        offset -= this.sums[next]!
        index = next
      }
    }
    return Math.min(index, this.heights.length - 1)
  }
}
