import { memo } from 'react'
import { ArrowRight, BellRing, CheckCircle2, CircleDashed, Clock, GitBranch, Link2, LoaderCircle, MessageSquare } from 'lucide-react'
import { verifyIssueUrl, isUuid } from '../data/parse'
import type { Family, Member, Activity as Status } from '../links/types'
import type { IssueMatch } from '../data/types'
import { TicketChip } from './TicketChip'
import { displayTitle } from './title'

type Props = {
  family: Pick<Family, 'root' | 'activity' | 'openTarget' | 'openLabel' | 'waitingLabel' | 'stepLine'> & {
    members: readonly (Pick<Member, 'ref' | 'title' | 'summary' | 'provider' | 'startedAt' | 'branch' | 'stepLine'> &
      Partial<Pick<Member, 'checks' | 'created'>>)[]
  }
  now: number
  open: (ref: string) => void
  external: (url: string) => void
  edit?: (root: string) => void
  home?: boolean
  ticket?: IssueMatch | null | undefined
  projectName?: string | undefined
}

const status: Record<Status, {label: string; Icon: typeof Clock}> = {
  working: { label: 'Working', Icon: LoaderCircle },
  waiting: { label: 'Needs you', Icon: BellRing },
  idle: { label: 'Idle', Icon: Clock },
  earlier: { label: 'Earlier', Icon: MessageSquare },
}

function elapsed(ms: number) {
  const seconds = Math.floor(Math.max(0, ms) / 1000)
  if (seconds < 60) return seconds + 's'
  const mins = Math.floor(seconds / 60)
  if (mins < 60) return mins + 'm'
  if (mins < 1440) return Math.floor(mins / 60) + 'h ' + mins % 60 + 'm'
  return Math.floor(mins / 1440) + 'd'
}

// Orbit supplies display keys for created tickets. A key alone cannot distinguish workspaces.
function badgeId(issue: IssueMatch) {
  const workspaceSlug = issue.url && URL.parse(issue.url)?.pathname.split('/')[1]
  return workspaceSlug && verifyIssueUrl(issue.url, { workspaceSlug }, issue.key)
    ? workspaceSlug + '/' + issue.key : issue.id
}

export const Activity = memo(function Activity({ family, open, external, now, home, ticket, projectName, edit }: Props) {
  const root = family.members.find(m => m.ref === family.root)
  if (!root) return null
  const active = family.members.find(m => m.ref === family.openTarget) ?? root
  const { label: fallback, Icon } = status[family.activity]
  const label = family.waitingLabel || fallback
  const summary = active.stepLine || family.stepLine || active.summary
  const { branch, checks } = root
  const created = new Map<string, IssueMatch>()
  const primary = ticket && badgeId(ticket)
  for (const member of family.members) {
    for (const issue of member.created ?? []) {
      const id = badgeId(issue)
      if (ticket && ((isUuid(ticket.id) && issue.id === ticket.id) || (id === primary && id.includes('/')))) continue
      created.set(id, issue)
    }
  }
  const badges = Array.from(created, ([id, t]) => <TicketChip key={id} ticket={t} onOpen={external} />)

  return <article className="activity-card" data-card-ref={family.root} data-activity={family.activity}>
    <button type="button" className="session-main" data-session-ref={family.root}
      aria-label={root.title + ' · ' + label + (active !== root ? ' · ' + (family.openLabel || 'Open ' + active.title) : '')}
      onClick={() => open(active.ref)}>
      <span className="session-first">
        <span className="session-name">{displayTitle(root.title, ticket?.key)}</span>
        <span className="session-context">
          <span className="session-provider">{active.provider}</span>
          <span className="session-status"><Icon aria-hidden size={14}/>{label}</span>
        </span>
      </span>
      {active !== root && <span className="session-child"><ArrowRight aria-hidden size={14} /><span>{active.title}</span></span>}
      {summary && <span className="session-summary">{summary}</span>}
    </button>
    <div className="session-meta">
      <time dateTime={new Date(root.startedAt).toISOString()} title={new Date(root.startedAt).toLocaleString()}>
        <Clock aria-hidden size={13}/>{elapsed(now - root.startedAt)}
      </time>
      {branch && <span className="session-branch" title={branch}><GitBranch size={13} aria-hidden/><span>{branch}</span></span>}
      {checks && checks.total > 0 && <span className="session-checks" title={checks.passed + ' of ' + checks.total + ' checks passed'}>
        {checks.passed === checks.total ? <CheckCircle2 size={13} className="passing" aria-hidden /> : <CircleDashed size={13} aria-hidden />}
        {checks.passed}/{checks.total}
      </span>}
      {home && ticket && <TicketChip ticket={ticket} onOpen={external}/>}
      {home && projectName && <span>{projectName}</span>}
      {badges.length > 1
        ? <details className="created-list"><summary>{badges.length} created issues</summary><div>{badges}</div></details>
        : badges[0]}
      {edit && <button type="button" className="session-link" title="Link to Linear" aria-label={'Link to Linear · ' + root.title}
        onClick={() => edit(root.ref)}><Link2 size={16} aria-hidden /></button>}
    </div>
  </article>
})
