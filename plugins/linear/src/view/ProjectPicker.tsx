import { memo, useEffect, useId, useState } from 'react'
import { Pin, Search } from 'lucide-react'
import { isIssueNumber, verifyIssueUrl } from '../data/parse'
import type { Catalog, IssueMatch, Project } from '../data/types'
import { TicketChip } from './TicketChip'

export type Filters = { mine: boolean, working: boolean }
export type Choice = { project: Project, issue?: IssueMatch }
type Props = {
  catalog: Catalog
  filters: Filters
  setFilters: (value: Filters) => void
  running?: ReadonlySet<string>
  pins: readonly string[]
  lookup: (key: string, signal: AbortSignal) => Promise<IssueMatch[]>
  choose: (value: Choice) => void
  dismiss: () => void
}
type Result = { query: string, matches: IssueMatch[], error?: boolean }

export function lookupKey(text: string, catalog: Catalog): string | null {
  const value = text.trim()
  const upper = value.toUpperCase()
  return isIssueNumber(upper) ? upper : verifyIssueUrl(value, catalog.identity)?.key ?? null
}

export const ProjectPicker = memo(function ProjectPicker({ catalog, filters, setFilters, running, pins, lookup, choose, dismiss }: Props) {
  const [text, setText] = useState('')
  const [result, setResult] = useState<Result | null>(null)
  const [selected, setSelected] = useState(-1)
  const [retry, setRetry] = useState(0)
  const id = useId()
  const query = lookupKey(text, catalog)
  const { workspaceId, userId } = catalog.identity
  useEffect(() => {
    setResult(null)
    if (!query) return
    const controller = new AbortController()
    const { signal } = controller
    lookup(query, signal).then(matches => {
      if (!signal.aborted) setResult({ query, matches })
    }, () => {
      if (!signal.aborted) setResult({ query, matches: [], error: true })
    })
    return () => controller.abort()
  }, [query, workspaceId, userId, lookup, retry])

  const unavailable = catalog.assignmentsAvailable === false || catalog.projects.some(p => p.mine === undefined)
  const { projects } = catalog
  const needle = text.trim().toLowerCase()
  const words = text.trim().toLocaleLowerCase().split(/\s+/)
  const options: Choice[] = []
  let filtered = false
  function add(project: Project, issue?: IssueMatch) {
    if ((filters.mine && !unavailable && !project.mine) || (filters.working && running && !running.has(project.id))) {
      filtered = true
    } else options.push(issue ? { project, issue } : { project })
  }
  if (query && result?.query === query) {
    for (const issue of result.matches) {
      const project = projects.find(p => p.id === issue.projectId)
      if (project) add(project, issue)
    }
  } else if (!query) {
    for (const project of projects) {
      if (!needle || project.key.toLowerCase().startsWith(needle)) add(project)
      else {
        const name = project.name.toLocaleLowerCase()
        if (words.every(word => name.includes(word))) add(project)
      }
    }
  }

  const current = options[selected]
  const busy = !!query && query !== result?.query
  const multi = !!query && options.length > 1
  const changeFilter = (value: Partial<Filters>) => {
    setSelected(-1)
    setFilters({ ...filters, ...value })
  }
  useEffect(() => {
    if (selected >= 0) document.getElementById(id + '-' + selected)?.scrollIntoView?.({ block: 'nearest' })
  }, [id, selected])

  return <div className="project-picker" onKeyDown={event => {
    if (event.key === 'Escape') { event.stopPropagation(); dismiss() }
  }}>
    <div className="picker-search">
      <Search size={15} aria-hidden />
      <input role="combobox" type="text" autoFocus autoComplete="off" aria-label="Find a project or issue"
        placeholder="Project name, issue number or link" value={text} aria-expanded="true" aria-autocomplete="list"
        aria-controls={id} aria-activedescendant={current ? id + '-' + selected : undefined}
        onChange={event => { setText(event.target.value); setSelected(-1) }}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing || !options.length) return
          if (event.key === 'Enter') {
            event.preventDefault()
            const choice = current ?? (options.length === 1 ? options[0] : undefined)
            if (choice) choose(choice)
          } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            const size = options.length
            setSelected(event.key === 'ArrowDown' ? (selected + 1) % size : selected < 1 ? size - 1 : selected - 1)
          }
        }} />
    </div>
    <div className="picker-filters">
      <label><input type="checkbox" disabled={unavailable} checked={filters.mine && !unavailable}
        onChange={e => changeFilter({ mine: e.target.checked })} />My projects</label>
      {running && <label><input type="checkbox" checked={filters.working}
        onChange={e => changeFilter({ working: e.target.checked })} />Working sessions</label>}
    </div>
    {unavailable && <p role="status">My projects is unavailable until all assignments load.</p>}
    {multi && <p role="status">Choose an issue to continue.</p>}
    <div role="listbox" id={id} aria-label="Project suggestions" aria-busy={busy}>
      {options.map(({ project, issue }, index) =>
        <button type="button" role="option" tabIndex={-1} key={issue?.id ?? project.id}
          id={id + '-' + index} aria-selected={selected === index}
          onClick={() => choose(options[index]!)}>
          <span>{issue?.title ?? project.name}<small>{issue ? project.name : project.key}</small></span>
          {issue && <TicketChip ticket={issue} />}
          {pins.includes(project.id) && <Pin size={13} aria-label="Pinned" />}
        </button>)}
    </div>
    {busy ? <p role="status">Looking up issues…</p>
      : query && result?.error ? <p role="alert">Issue lookup failed. <button type="button" onClick={() => setRetry(n => n + 1)}>Retry</button></p>
      : !options.length && <p role="status">
          {filtered ? <>No projects match these filters. <button type="button"
            onClick={() => changeFilter({ mine: false, working: false })}>Clear filters</button></>
            : 'No matching projects. Try another name or change the filters.'}
        </p>}
  </div>
})
