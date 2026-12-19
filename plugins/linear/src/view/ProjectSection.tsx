import { useEffect, useState } from 'react'
import { ArrowUpRight, ChevronDown, ChevronRight, FolderKanban, Pin, Plus, RotateCw } from 'lucide-react'
import type { Issue, Project } from '../data/types'
import { Activity } from './Activity'
import { IssueMarkdown } from './IssueMarkdown'
import { searchSection, type Card, type SectionData } from './search'
import { TicketChip } from './TicketChip'
import { displayTitle } from './title'

type Props = SectionData & {
  project: Project
  pinned: boolean
  now: number
  counts: { waiting: number, working: number }
  loading: boolean
  error: string | null
  updatedAt: number | null
  changeFold: (id: string, expanded: boolean) => void
  pin: () => void
  retry: () => void
  start: (project: string, issue?: string) => void
  open: (ref: string) => void
  edit?: ((root: string) => void) | undefined
  external: (url: string) => void
  details: (id: string, signal: AbortSignal) => Promise<string>
}

export function Counts({waiting, working}: Props['counts']) {
  return <span className="counts">
    {waiting > 0 && <span className="waiting">{waiting} needs you</span>}
    {working > 0 && <span className="working">{working} working</span>}
  </span>
}

function Detail({ id, load }: { id:string, load:Props['details'] }) {
  const [body, setBody] = useState<string>()
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setError(false)
    setBody(undefined)
    load(id, controller.signal).then(text => {
      if (!controller.signal.aborted) setBody(text)
    }, () => { if (!controller.signal.aborted) setError(true) })
    return () => controller.abort()
  }, [id, load, attempt])
  return <div className="detail">{error
    ? <p role="alert">Description unavailable. <button onClick={() => setAttempt(a => a+1)}>Retry</button></p>
    : body === undefined ? 'Loading description…' : <IssueMarkdown body={body || 'No description.'}/>}</div>
}

function Cards({ cards, at, config }: {cards: Card[], at:string, config:Props}) {
  const { folds, query, now, edit, open, external, changeFold } = config
  const key = 'history-' + at
  const earlier = cards.filter(c => c.family.activity === 'earlier')
  const expanded = !!query.trim() || !!folds[key]
  const render = ({ family, related, ticket }: Card) => {
    const root = family.members.find(m => m.ref === family.root)
    if (related && root) return <button type="button" className="related" key={family.root}
      data-session-ref={family.root} data-related-reference onClick={() => open(family.openTarget)}>
      <ArrowUpRight size={14} aria-hidden/>
      <span>{displayTitle(root.title, ticket?.key) + (ticket ? ' · ' + ticket.key : '')}</span>
      <span>{family.activity === 'waiting' ? 'Needs you' : family.activity === 'working' ? 'Working' : 'Idle'}</span>
    </button>
    return <Activity key={family.root} family={family} ticket={ticket}
      {...(edit && {edit})} now={now} open={open} external={external} />
  }
  return <>
    {cards.filter(c => c.family.activity !== 'earlier').map(render)}
    {!!earlier.length && <>
      <button className="disclosure" aria-expanded={expanded}
        onClick={() => changeFold(key, !expanded)}>{expanded ? <ChevronDown size={14}/> : <ChevronRight size={14}/>}
        Earlier sessions ({earlier.length})</button>
      {expanded && earlier.map(render)}
    </>}
  </>
}

export function ProjectSection(props: Props) {
  const { project, tree, pinned, all, folds, jump, counts, query, loading, updatedAt, error,
    changeFold, retry, start, external, pin, now } = props
  const [detail, setDetail] = useState<string | null>(null)
  const { rows, direct, missing, projectMatch, total, done } = searchSection(props, project.name)
  const search = !!query.trim()
  if (search && !projectMatch && !rows.length && !direct.length && !missing.length) return null
  const expanded = search || !!jump || (folds.project ?? true)
  const sessionsOpen = search || (folds.direct ?? true)
  const icon = (open: boolean) => open ? <ChevronDown size={15} aria-hidden/> : <ChevronRight size={15} aria-hidden/>
  const disclosure = (issue: Issue, open: boolean) => <button className="fold" aria-expanded={open}
    aria-label={(open ? 'Collapse ' : 'Expand ') + issue.key} disabled={all || search}
    onClick={() => changeFold(issue.id, !open)}>{icon(open)}</button>
  const pinText = (pinned ? 'Unpin ' : 'Pin ') + project.name
  return <section className="project" data-project-id={project.id} aria-label={project.name}>
    <header data-project-heading>
      <button className="fold" aria-label={(expanded ? 'Collapse ' : 'Expand ') + project.name}
        aria-expanded={expanded} disabled={search} onClick={() => changeFold('project', !expanded)}>{icon(expanded)}</button>
      <div className="project-caption">
        <div className="project-name"><FolderKanban size={16} aria-hidden/><h2>{project.name}</h2>
          {!pinned && <span className="auto">Auto</span>}
        </div>
        <div className="project-summary"><Counts {...counts}/>{tree && <span>{done}/{total} issues</span>}</div>
      </div>
      <button className="pin" aria-label={pinText} title={pinText} aria-pressed={pinned} onClick={pin}>
        <Pin aria-hidden size={15} fill={pinned ? 'currentColor' : 'none'}/></button>
      <button aria-label={'New session in ' + project.name} className="new" onClick={() => start(project.id)}>
        <Plus size={15} aria-hidden/>New session</button>
    </header>
    {expanded && <div className="project-body">
      {!!direct.length && <>
        <button className="disclosure" aria-expanded={sessionsOpen} onClick={() => changeFold('direct', !sessionsOpen)}>
          {icon(sessionsOpen)}Project sessions</button>
        {sessionsOpen && <Cards cards={direct} at="direct" config={props}/>}
      </>}
      {error && <div role="alert" className="page-note">{error}
        {updatedAt !== null && ' · Updated ' + Math.max(0, Math.floor((now-updatedAt)/60000)) + ' min ago'}
        <button onClick={retry}><RotateCw size={13} aria-hidden/>Retry</button></div>}
      {loading && !tree && <p className="page-note" role="status">Loading issues…</p>}
      {missing.map(card => <div key={card.family.root}>
        {card.ticket && <TicketChip ticket={card.ticket} onOpen={external}/>}
        <Cards cards={[card]} at={card.family.root} config={props}/>
      </div>)}
      {tree && !tree.byId.size && !error && !missing.length && <p className="page-note">No issues yet.</p>}
      {rows.map(row => {
        const { issue, children, missingParent } = row.branch
        const open = detail === issue.id
        return <div className="issue" data-issue-id={issue.id} key={issue.id} data-highlight={jump === issue.id}
          style={{ marginInlineStart: 'min(' + row.depth * 18 + 'px, 14%)' }}>
          <div className="issue-row" data-issue-row>
            {children.length ? disclosure(issue, row.expanded) : <span className="leaf" />}
            <button className="issue-title" aria-expanded={open} onClick={() => setDetail(open ? null : issue.id)}>
              {issue.title}</button>
            {!!children.length && row.total > 0 && <span className="progress">{row.done}/{row.total}</span>}
            <TicketChip ticket={issue} onOpen={external} />
            <button className="plus" title={'New session on ' + issue.key} aria-label={'Start session on ' + issue.key}
              onClick={() => start(project.id, issue.id)}><Plus size={16} aria-hidden/></button>
          </div>
          {missingParent && <small className="orphan">Parent unavailable</small>}
          {!row.expanded && children.length > 0 && (row.waiting + row.working > 0) &&
            <div className="folded-summary"><Counts waiting={row.waiting} working={row.working}/></div>}
          {open && <Detail id={issue.id} load={props.details}/>}
          <Cards cards={row.cards} at={issue.id} config={props}/>
        </div>
      })}
    </div>}
  </section>
}
