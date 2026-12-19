import type { ComponentProps } from 'react'
import type { IssueMatch } from '../data/types'
import type { ProjectTree, IssueBranch } from '../data/tree'
import type { Activity } from './Activity'
import { displayTitle } from './title'

export type Card = { family: ComponentProps<typeof Activity>['family'], ticket?: IssueMatch | undefined, related?: boolean }
type Rollup = {
  visible: boolean
  reveal: boolean
  waiting: number
  working: number
  done: number
  total: number
  cards: Card[]
}
export type Row = Rollup & { branch: IssueBranch, depth: number, expanded: boolean }
export type FoldState = Readonly<Record<string, boolean>>
export type SectionData = {
  tree: ProjectTree | null
  byIssue: ReadonlyMap<string, readonly Card[]>
  direct: readonly Card[]
  all: boolean
  query: string
  jump: string | null
  folds: FoldState
}

export function searchSection(data: SectionData, projectName: string) {
  const { tree, byIssue, direct, all, jump, folds } = data
  const q = data.query.trim().toLowerCase()
  const matches = (text: string) => text.toLowerCase().includes(q)
  const projectMatch = matches(projectName)
  const matchCards = (items: readonly Card[]) => items.filter(({ family, ticket }) =>
    projectMatch || (ticket && (matches(ticket.key) || matches(ticket.title))) ||
    family.members.some(m => matches(m.title) || matches(displayTitle(m.title, ticket?.key))))
  const map = new Map<string, Rollup>()
  const order: IssueBranch[] = []
  const stack = [...tree?.roots ?? []].reverse()
  while (stack.length) {
    const branch = stack.pop()!
    order.push(branch)
    for (let i = branch.children.length - 1; i >= 0; i--) stack.push(branch.children[i]!)
  }
  let done = 0, total = 0
  for (const { issue, children } of order.reverse()) {
    const cards = byIssue.get(issue.id) ?? []
    const own = projectMatch || matches(issue.title) || matches(issue.key)
    const filtered = own ? [...cards] : matchCards(cards)
    const entry: Rollup = { cards:filtered, working:0, waiting:0, visible:own || !!filtered.length,
      reveal:jump === issue.id, done:0, total:0 }
    for (const { family, related } of cards) {
      if (related) continue
      if (family.activity === 'working') entry.working++
      if (family.activity === 'waiting') entry.waiting++
    }
    if (issue.statusType !== 'canceled') total++
    if (issue.statusType === 'completed') done++
    for (const child of children) {
      const sub = map.get(child.issue.id)!
      entry.working += sub.working
      entry.waiting += sub.waiting
      entry.total += sub.total + Number(child.issue.statusType !== 'canceled')
      entry.done += sub.done + Number(child.issue.statusType === 'completed')
      entry.visible ||= sub.visible
      entry.reveal ||= sub.reveal
    }
    map.set(issue.id, entry)
  }
  const rows: Row[] = []
  const pending = [...tree?.roots ?? []].reverse().map(branch => ({ branch, depth:0 }))
  while (pending.length) {
    const { branch, depth } = pending.pop()!
    const entry = map.get(branch.issue.id)!
    if (!entry.visible) continue
    const expanded = all || !!q || entry.reveal || (folds[branch.issue.id] ?? !!(entry.working || entry.waiting))
    rows.push({ ...entry, expanded, branch, depth })
    if (expanded) for (let i = branch.children.length - 1; i >= 0; i--) {
      pending.push({ branch:branch.children[i]!, depth:depth + 1 })
    }
  }

  const missing: Card[] = []
  for (const [id, cards] of byIssue) {
    if (tree?.byId.has(id)) continue
    missing.push(...matchCards(cards).filter(card => !card.related))
  }
  return { rows, missing, done, total, direct:matchCards(direct), projectMatch }
}
