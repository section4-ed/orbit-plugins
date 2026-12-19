import { useEffect, useId, useLayoutEffect, useRef, useState, type ComponentProps } from 'react'
import { ChevronDown, FolderPlus, RotateCw, Search, X } from 'lucide-react'
import { Counts, ProjectSection } from './ProjectSection'
import { ProjectPicker } from './ProjectPicker'
import { captureAnchor, findSessionNavigation, restoreAnchor, sessionNavigationSelector, type Anchor } from './scroll'

export type Jump = { projectId: string, issueId: string }

type Section = Omit<ComponentProps<typeof ProjectSection>, 'now' | 'all' | 'jump' | 'query'>
export type Positions = { normal: Anchor | null, search: Anchor | null, focusAnchor?: Anchor | undefined, appliedJump?: Jump | undefined }
export type MonitorProps = Omit<ComponentProps<typeof ProjectPicker>, 'dismiss'> & {
  sections: Section[]
  query: string
  setQuery: (value: string) => void
  all: boolean
  setAll: (value: boolean) => void
  includeActive: boolean
  setIncludeActive: (value: boolean) => void
  /** Shared through Back. Only the normal position is saved outside this visit. */
  positions: Positions
  saveAnchor: (value: Anchor) => void
  jump: Jump | null
  refresh: () => void
  refreshing: boolean
}

export function Monitor(props: MonitorProps) {
  const { sections, query, all, jump, includeActive, positions, saveAnchor } = props
  const [picking, setPicking] = useState(false)
  const [now, setNow] = useState(Date.now)
  const dropdown = useRef<HTMLDivElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const restored = useRef<number | null>(null)
  const searching = !!query.trim()
  const menuId = useId()
  const total = sections.reduce((sum, { counts }) =>
    ({ working:sum.working + counts.working, waiting:sum.waiting + counts.waiting }), { working:0, waiting:0 })

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    if (!picking) return
    function closeOutside(event: PointerEvent) {
      if (!dropdown.current?.contains(event.target as Node)) setPicking(false)
    }
    document.addEventListener('pointerdown', closeOutside)
    return () => document.removeEventListener('pointerdown', closeOutside)
  }, [picking])

  function record(anchor: Anchor) {
    if (searching) positions.search = anchor
    else {
      positions.normal = anchor
      saveAnchor(anchor)
    }
  }

  useLayoutEffect(() => {
    const el = scroller.current
    if (!el) return
    const anchor = searching ? positions.search : positions.normal
    if (!searching && jump && jump !== positions.appliedJump) {
      const target = { ...jump, offset:-4, top:0 }
      if (restoreAnchor(el, target)) {
        positions.appliedJump = jump
        record({ ...target, top:el.scrollTop })
      }
    } else if (anchor) restoreAnchor(el, anchor)
    else el.scrollTop = 0
    if (!jump) positions.appliedJump = undefined
    restored.current = el.scrollTop
    if (positions.focusAnchor) {
      const action = findSessionNavigation(el, positions.focusAnchor)
      // A pending issue page renders an interim card outside its issue. React
      // replaces that node when the tree arrives, taking focus with it.
      const section = sections.find(item => item.project.id === positions.focusAnchor?.projectId)
      const interim = positions.focusAnchor.issueId && !action?.closest('[data-issue-id]') && section?.loading
      if (action && !interim) {
        action.focus({preventScroll:true})
        positions.focusAnchor = undefined
      }
    }
  }, [sections, query, all, jump, positions])

  const close = () => { setPicking(false); toggle.current?.focus() }
  function search(value: string) {
    positions.search = null
    props.setQuery(value)
  }
  return <div className="projects-monitor">
    <header className="monitor-head">
      <div className="monitor-line">
        <div ref={dropdown} className="project-select">
          <h1 aria-label="Projects"><button type="button" ref={toggle} aria-label="Choose projects" aria-expanded={picking}
            aria-controls={picking ? menuId : undefined} onClick={() => setPicking(!picking)}
            onKeyDown={e => { if (e.key === 'ArrowDown') setPicking(true) }}>
            Projects<ChevronDown size={17} aria-hidden/>
          </button></h1>
          {picking && <div className="picker-popover" id={menuId}>
            <ProjectPicker catalog={props.catalog} filters={props.filters} setFilters={props.setFilters}
              {...(props.running && { running: props.running })} pins={props.pins} lookup={props.lookup}
              choose={choice => { close(); props.choose(choice) }} dismiss={close}/>
          </div>}
        </div>
        <Counts {...total}/>
        <button type="button" title="Sync now" aria-label="Sync now" className="sync"
          disabled={props.refreshing} onClick={props.refresh}><RotateCw size={16} aria-hidden/></button>
      </div>
      <div className="monitor-tools">
        <label className="stack-search"><Search size={15} aria-hidden/>
          <input ref={input} type="search" aria-label="Search projects, issues and sessions"
            value={query} placeholder="Search projects, issues and sessions"
            onKeyDown={event => { if (event.key === 'Escape') search('') }}
            onChange={event => search(event.target.value)}/>
          {query && <button type="button" aria-label="Clear search" onClick={() => { search(''); input.current?.focus() }}>
            <X aria-hidden size={14}/></button>}
        </label>
        <button type="button" role="switch" aria-checked={includeActive} className="include"
          onClick={() => props.setIncludeActive(!includeActive)}>
          <span aria-hidden/>Include active</button>
        <label><input type="checkbox" checked={all} onChange={e => props.setAll(e.target.checked)}/>All issues</label>
      </div>
    </header>
    <div className="stack-scroll" ref={scroller} onScroll={event => {
      const root = event.currentTarget
      if (restored.current === root.scrollTop) return
      restored.current = null
      const anchor = captureAnchor(root)
      if (anchor) record(anchor)
    }} onClickCapture={event => {
      const action = (event.target as Element).closest<HTMLElement>(sessionNavigationSelector)
      if (!action) return
      const anchor = captureAnchor(event.currentTarget, action)
      if (anchor) { positions.focusAnchor = anchor; record(anchor) }
    }}>
      {sections.map(section => <ProjectSection key={section.project.id} {...section} all={all} query={query} now={now}
        jump={jump?.projectId === section.project.id ? jump.issueId : null}/>)}
      {sections.length === 0
        ? <div className="stack-empty"><button onClick={() => setPicking(true)}><FolderPlus size={18}/>Add a project</button></div>
        : searching && <div className="stack-empty no-results" role="status">No matches</div>}
    </div>
  </div>
}
