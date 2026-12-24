import { createContext, memo, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { ArrowUpRight, ChevronDown, ChevronRight, FolderKanban, Pin, Plus, RotateCw } from 'lucide-react'
import type { Issue, Project } from '../data/types'
import type { ProjectsModel } from './state'
import { Activity } from './Activity'
import { IssueMarkdown } from './IssueMarkdown'
import { searchSection, type Card, type Row, type SectionData } from './search'
import { TicketChip } from './TicketChip'
import { displayTitle } from './title'

export type ProjectConfig = SectionData & {
  project: Project
  pinned: boolean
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

export function Counts({waiting, working}: ProjectConfig['counts']) {
  return <span className="counts">
    {waiting > 0 && <span className="waiting">{waiting} needs you</span>}
    {working > 0 && <span className="working">{working} working</span>}
  </span>
}

export type DetailCache = Map<string, { load: ProjectConfig['details'], updatedAt: number | null, text: string }>

function Detail({ id, load, updatedAt, cache }: {
  id: string, load: ProjectConfig['details'], updatedAt: number | null, cache?: DetailCache | undefined
}) {
  const [body, setBody] = useState<string>()
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const cached = cache?.get(id)
    setError(false)
    if (cached?.load === load && cached.updatedAt === updatedAt) { setBody(cached.text); return }
    const controller = new AbortController()
    setBody(undefined)
    load(id, controller.signal).then(text => {
      if (controller.signal.aborted) return
      // Keep open details available across short scrolls without retaining a history of bodies.
      if (cache && text.length <= 64_000) {
        if (cache.size >= 16) cache.delete(cache.keys().next().value!)
        cache.set(id, { load, updatedAt, text })
      }
      setBody(text)
    }, () => { if (!controller.signal.aborted) setError(true) })
    return () => controller.abort()
  }, [id, load, updatedAt, cache, attempt])
  return <div className="detail">{error
    ? <p role="alert">Description unavailable. <button onClick={() => setAttempt(a => a+1)}>Retry</button></p>
    : body === undefined ? 'Loading description…' : <IssueMarkdown body={body || 'No description.'}/>}</div>
}

export const ActivityTime = createContext(0)

export function ActivityClock({ children }: { children: ReactNode }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined
    function visibility() {
      clearInterval(timer)
      if (document.hidden) return
      setNow(Date.now())
      timer = setInterval(() => setNow(Date.now()), 1000)
    }
    visibility()
    document.addEventListener('visibilitychange', visibility)
    return () => {
      document.removeEventListener('visibilitychange', visibility)
      clearInterval(timer)
    }
  }, [])
  return <ActivityTime.Provider value={now}>{children}</ActivityTime.Provider>
}

const icon = (open: boolean) => open ? <ChevronDown size={15} aria-hidden/> : <ChevronRight size={15} aria-hidden/>

type History = { kind: 'history', id: string, count: number, expanded: boolean }
type Session = { kind: 'session', card: Card }
type CardPart = History | Session

function cardParts(cards: Card[], at: string, config: ProjectConfig): CardPart[] {
  if (!cards.length) return []
  const parts: CardPart[] = []
  const earlier: Session[] = []
  for (const card of cards) {
    const part: Session = { kind: 'session', card }
    if (card.family.activity === 'earlier') earlier.push(part)
    else parts.push(part)
  }
  const id = 'history-' + at
  const expanded = !!config.query.trim() || !!config.folds[id]
  if (earlier.length) {
    parts.push({ kind: 'history', id, count: earlier.length, expanded })
    if (expanded) parts.push(...earlier)
  }
  return parts
}

export type ProjectPart = CardPart | { kind: 'direct', expanded: boolean }
  | { kind: 'error' | 'loading' | 'empty' }
  | { kind: 'missing', card: Card, parts: CardPart[] }
  | { kind: 'issue', row: Row, parts: CardPart[] }

export function projectContent(config: ProjectConfig) {
  const { project, tree, folds, query, jump, error, loading } = config
  const { rows, direct, missing, projectMatch, total, done } = searchSection(config, project.name)
  const search = !!query.trim()
  if (search && !projectMatch && !rows.length && !direct.length && !missing.length) return null
  const expanded = search || !!jump || (folds.project ?? true)
  const parts: ProjectPart[] = []
  if (expanded) {
    const sessionsOpen = search || (folds.direct ?? true)
    if (direct.length) {
      parts.push({ kind: 'direct', expanded: sessionsOpen })
      if (sessionsOpen) parts.push(...cardParts(direct, 'direct', config))
    }
    if (error) parts.push({ kind: 'error' })
    if (loading && !tree) parts.push({ kind: 'loading' })
    for (const card of missing) parts.push({ kind: 'missing', card, parts: cardParts([card], card.family.root, config) })
    if (tree && !tree.byId.size && !error && !missing.length) parts.push({ kind: 'empty' })
    for (const row of rows) parts.push({ kind: 'issue', row, parts: cardParts(row.cards, row.branch.issue.id, config) })
  }
  return { config, search, expanded, total, done, parts }
}

export type ProjectContent = NonNullable<ReturnType<typeof projectContent>>

export const LiveCards = createContext<ProjectsModel | null>(null)
const idle = () => () => {}

function SessionCard({ card: { family: initial, related, ticket }, config }: { card: Card, config: ProjectConfig }) {
  // Keep display-only changes independent of issue rollups and stack measurements.
  const model = useContext(LiveCards)
  const family = useSyncExternalStore(model?.subscribe ?? idle,
    () => model?.getSnapshot().placement.byRoot.get(initial.root)?.family ?? initial)
  const now = useContext(ActivityTime)
  const { open, edit, external } = config
  const root = family.members.find(m => m.ref === family.root)
  if (related && root) return <button type="button" className="related"
    data-session-ref={family.root} data-related-reference onClick={() => open(family.openTarget)}>
    <ArrowUpRight size={14} aria-hidden/>
    <span>{displayTitle(root.title, ticket?.key) + (ticket ? ' · ' + ticket.key : '')}</span>
    <span>{family.activity === 'waiting' ? 'Needs you' : family.activity === 'working' ? 'Working' : 'Idle'}</span>
  </button>
  return <Activity family={family} ticket={ticket} {...(edit && {edit})} now={now} open={open} external={external}/>
}

function PageError({ error, updatedAt, retry }: ProjectConfig) {
  const now = useContext(ActivityTime)
  return <div role="alert" className="page-note">{error}
    {updatedAt !== null && ' · Updated ' + Math.max(0, Math.floor((now-updatedAt)/60000)) + ' min ago'}
    <button onClick={retry}><RotateCw size={13} aria-hidden/>Retry</button></div>
}

export function partKey(part: ProjectPart) {
  switch (part.kind) {
    case 'issue': return ['issue', part.row.branch.issue.id]
    case 'missing': case 'session': return [part.kind, part.card.family.root]
    case 'history': return ['history', part.id]
    default: return [part.kind]
  }
}

export function ProjectHeading({ content, index }: { content: ProjectContent, index?: number }) {
  const { config: { project, pinned, tree, counts, changeFold, pin, start }, search, expanded, total, done } = content
  const pinText = (pinned ? 'Unpin ' : 'Pin ') + project.name
  return <header data-project-heading data-stack-index={index}>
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
}

export const ProjectPartView = memo(function ProjectPartView({ part, config, detail, setDetail, detailCache }: {
  part: ProjectPart, config: ProjectConfig, detail: string | null,
  setDetail: (project: string, id: string | null) => void, detailCache?: DetailCache | undefined,
}) {
  const { project, all, query, jump, changeFold, start, external } = config
  const cards = (parts: CardPart[]) => parts.map(item => <ProjectPartView key={JSON.stringify(partKey(item))}
    part={item} config={config} detail={detail} setDetail={setDetail}/>)
  switch (part.kind) {
    case 'session': return <SessionCard card={part.card} config={config}/>
    case 'history': return <button className="disclosure" aria-expanded={part.expanded}
      onClick={() => changeFold(part.id, !part.expanded)}>{icon(part.expanded)}Earlier sessions ({part.count})</button>
    case 'direct': return <button className="disclosure" aria-expanded={part.expanded}
      onClick={() => changeFold('direct', !part.expanded)}>{icon(part.expanded)}Project sessions</button>
    case 'error': return <PageError {...config}/>
    case 'loading': return <p className="page-note" role="status">Loading issues…</p>
    case 'empty': return <p className="page-note">No issues yet.</p>
    case 'missing': return <div>
      {part.card.ticket && <TicketChip ticket={part.card.ticket} onOpen={external}/>}
      {cards(part.parts)}
    </div>
    case 'issue': {
      const { row } = part
      const { issue, children, missingParent } = row.branch
      const open = detail === issue.id
      return <div className="issue" data-issue-id={issue.id} data-highlight={jump === issue.id}
        style={{ marginInlineStart: 'min(' + row.depth * 18 + 'px, 14%)' }}>
        <div className="issue-row" data-issue-row>
          {children.length ? <button className="fold" aria-expanded={row.expanded}
            aria-label={(row.expanded ? 'Collapse ' : 'Expand ') + issue.key} disabled={all || !!query.trim()}
            onClick={() => changeFold(issue.id, !row.expanded)}>{icon(row.expanded)}</button> : <span className="leaf"/>}
          <button className="issue-title" aria-expanded={open} onClick={() => setDetail(project.id, open ? null : issue.id)}>{issue.title}</button>
          {!!children.length && row.total > 0 && <span className="progress">{row.done}/{row.total}</span>}
          <TicketChip ticket={issue} onOpen={external}/>
          <button className="plus" title={'New session on ' + issue.key} aria-label={'Start session on ' + issue.key}
            onClick={() => start(project.id, issue.id)}><Plus size={16} aria-hidden/></button>
        </div>
        {missingParent && <small className="orphan">Parent unavailable</small>}
        {!row.expanded && children.length > 0 && (row.waiting + row.working > 0) &&
          <div className="folded-summary"><Counts waiting={row.waiting} working={row.working}/></div>}
        {open && <Detail id={issue.id} load={config.details} updatedAt={config.updatedAt} cache={detailCache}/>}
        {cards(part.parts)}
      </div>
    }
  }
})

export function ProjectSection({ now, ...config }: ProjectConfig & { now: number }) {
  const [detail, setDetail] = useState<string | null>(null)
  const content = projectContent(config)
  if (!content) return null
  return <ActivityTime.Provider value={now}>
    <section className="project" data-project-id={config.project.id} aria-label={config.project.name}>
      <ProjectHeading content={content}/>
      {content.expanded && <div className="project-body">
        {content.parts.map(part => <ProjectPartView key={JSON.stringify(partKey(part))}
          part={part} config={config} detail={detail} setDetail={(_, issue) => setDetail(issue)}/>)}
      </div>}
    </section>
  </ActivityTime.Provider>
}
