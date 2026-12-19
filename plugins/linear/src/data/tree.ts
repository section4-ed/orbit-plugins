import type { Issue } from './types'

export type IssueBranch = {
  issue: Issue
  children: IssueBranch[]
  parentId: string | null
  missingParent: boolean
}

export type ProjectTree = { roots: IssueBranch[]; byId: ReadonlyMap<string, IssueBranch> }

export function projectTree(issues: Issue[]): ProjectTree {
  const ordered = issues.map(issue => {
    const separator = issue.key.lastIndexOf('-')
    return { issue, team: issue.key.slice(0, separator), number: BigInt(issue.key.slice(separator + 1)) }
  }).sort((a, b) => {
    if (a.number !== b.number) return a.number < b.number ? -1 : 1
    return a.team.localeCompare(b.team) || a.issue.id.localeCompare(b.issue.id)
  })

  const byId = new Map<string, IssueBranch>()
  const byKey = new Map<string, IssueBranch>()
  for (const { issue } of ordered) {
    const branch = { issue, children: [], parentId: null, missingParent: false }
    byId.set(issue.id, branch)
    byKey.set(issue.key, branch)
  }
  for (const branch of byId.values()) {
    if (branch.issue.parent === null) continue
    const parent = byId.get(branch.issue.parent) ?? byKey.get(branch.issue.parent)
    branch.parentId = parent?.issue.id ?? null
    branch.missingParent = !parent
  }

  // A path may reach a cycle through an unrelated child. Choose the earliest
  // ordered member of the cycle itself and make it a root.
  const rank = new Map([...byId.keys()].map((id, index) => [id, index]))
  const visited = new Set<string>()
  for (const start of byId.values()) {
    const path = new Map<string, number>()
    let next: IssueBranch | undefined = start
    while (next && !visited.has(next.issue.id)) {
      const id: string = next.issue.id
      path.set(id, path.size)
      visited.add(id)
      next = next.parentId === null ? undefined : byId.get(next.parentId)
    }
    const cycleAt = next && path.get(next.issue.id)
    if (!next || cycleAt === undefined) continue
    let first = next.issue.id
    for (const [id, position] of path) {
      if (position >= cycleAt && rank.get(id)! < rank.get(first)!) first = id
    }
    byId.get(first)!.parentId = null
  }

  const roots: IssueBranch[] = []
  for (const branch of byId.values()) {
    const parent = branch.parentId === null ? undefined : byId.get(branch.parentId)
    if (parent) parent.children.push(branch)
    else roots.push(branch)
  }
  return { roots, byId }
}
