import { useCallback, useEffect, useId, useRef, useState, type ComponentProps } from 'react'
import type { ConnectionChange, ConnectionProvider } from '../../sdk/orbit-projects-v0.0.2'
import { ChevronDown, RotateCw, Search, X } from 'lucide-react'
import { Counts } from './ProjectSection'
import { ProjectPicker, type Choice } from './ProjectPicker'
import type { Anchor } from './scroll'
import type { StackSection } from './stackLayout'
import { ProjectStack } from './ProjectStack'

export type Jump = { projectId: string, issueId: string }

export type Positions = { normal: Anchor | null, search: Anchor | null, focusAnchor?: Anchor | undefined, appliedJump?: Jump | undefined }
export type MonitorProps = Omit<ComponentProps<typeof ProjectPicker>, 'dismiss'> & {
  sections: StackSection[]
  connection: {
    provider: ConnectionProvider
    change?: (() => Promise<ConnectionChange>) | undefined
  }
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
  /** Null once a complete list has arrived, including an empty one. */
  initialProgress: number | null
  catalogFailed: boolean
}

function ConnectionStatus({ identity, workspace, connection, changing, setChanging }: {
  changing: boolean
  setChanging: (value: boolean) => void
  identity: MonitorProps['catalog']['identity']
  workspace: string
  connection: MonitorProps['connection']
}) {
  const [status, setStatus] = useState('')
  const change = connection.change
  const provider = connection.provider === 'claude' ? 'Claude Code' : 'Codex'

  async function chooseConnection() {
    if (!change || changing) return
    setChanging(true)
    setStatus('')
    try {
      const result = await change()
      if (result === 'unchanged') setStatus('Linear connection unchanged.')
      if (result === 'unavailable') setStatus('No verified Linear connection is available. Check your Linear setup and try again.')
    } catch {
      setStatus('Couldn’t change the Linear connection. Try again or reopen the Linear tab.')
    } finally {
      setChanging(false)
    }
  }

  return <>
    <div className="linear-connection">
      <span>Connected to Linear via {provider} · <strong title={identity.workspaceId}>{workspace}</strong>
        {' · '}<span title={identity.userId}>Account {identity.userId.slice(0, 8)}</span>
      </span>
      {change && <button type="button" aria-disabled={changing} onClick={chooseConnection}>Change connection</button>}
    </div>
    {change && <div role="status" className="connection-status">{changing ? 'Choosing a Linear connection…' : status}</div>}
  </>
}

export function Monitor(props: MonitorProps) {
  const { sections, query, all, jump, includeActive, positions, saveAnchor, initialProgress } = props
  const [changing, setChanging] = useState(false)
  const [picking, setPicking] = useState(false)
  const dropdown = useRef<HTMLDivElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const menuId = useId()
  const { identity, projects } = props.catalog
  const count = projects.length
  const workspace = identity.workspaceSlug ?? identity.workspaceId.slice(0, 8)
  const canBrowse = count > 0
  const pickerOpen = picking && canBrowse
  useEffect(() => {
    if (!canBrowse) setPicking(false)
  }, [canBrowse])
  const total = sections.reduce((sum, { counts }) =>
    ({ working:sum.working + counts.working, waiting:sum.waiting + counts.waiting }), { working:0, waiting:0 })

  useEffect(() => {
    if (!picking) return
    function closeOutside(event: PointerEvent) {
      if (!dropdown.current?.contains(event.target as Node)) setPicking(false)
    }
    document.addEventListener('pointerdown', closeOutside)
    return () => document.removeEventListener('pointerdown', closeOutside)
  }, [picking])

  // Stable actions keep the one-second activity clock out of the project picker.
  const close = useCallback(() => { setPicking(false); toggle.current?.focus() }, [])
  const { choose } = props
  const select = useCallback((choice: Choice) => { close(); choose(choice) }, [close, choose])
  function search(value: string) {
    positions.search = null
    props.setQuery(value)
  }
  // React 18 passes the HTML inert attribute through as a string.
  const locked = changing ? { inert: '' } : {}
  return <div className="projects-monitor">
    <header className="monitor-head">
      <div className="monitor-line" {...locked}>
        <div ref={dropdown} className="project-select">
          <h1 aria-label="Projects"><button type="button" ref={toggle} aria-label="Choose projects" disabled={!canBrowse} aria-expanded={pickerOpen}
            aria-controls={pickerOpen ? menuId : undefined} onClick={() => setPicking(!picking)}
            onKeyDown={e => { if (e.key === 'ArrowDown') setPicking(true) }}>
            Projects<ChevronDown size={17} aria-hidden/>
          </button></h1>
          {pickerOpen && <div className="picker-popover" id={menuId}>
            <ProjectPicker catalog={props.catalog} filters={props.filters} setFilters={props.setFilters}
              {...(props.running && { running: props.running })} pins={props.pins} lookup={props.lookup}
              choose={select} dismiss={close}/>
          </div>}
        </div>
        <Counts {...total}/>
        <button type="button" title={props.refreshing ? 'Refreshing Linear…' : 'Sync now'} aria-label="Sync now"
          aria-busy={props.refreshing} className="sync"
          disabled={props.refreshing} onClick={props.refresh}><RotateCw size={16} aria-hidden/></button>
      </div>
      <ConnectionStatus identity={identity} workspace={workspace} connection={props.connection} changing={changing} setChanging={setChanging}/>
      {props.catalogFailed && <p className="discovery-error" role="alert">
        Couldn’t {initialProgress === null ? 'refresh' : 'load'} Linear projects. {initialProgress === null && 'Showing the last result. '}
        Check your connection and workspace access. <button onClick={props.refresh}>Retry</button>
      </p>}
      <div className="monitor-tools" {...locked}>
        <label className="stack-search"><Search size={15} aria-hidden/>
          <input ref={input} type="search" aria-label="Search projects, issues and sessions"
            value={query} disabled={!sections.length} placeholder="Search projects, issues and sessions"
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
    <ProjectStack sections={sections} query={query} all={all} jump={jump} positions={positions} saveAnchor={saveAnchor} locked={locked}>
      {sections.length === 0 && (canBrowse
        ? <div className="stack-empty discovery">
            <strong>{count} {count === 1 ? 'project' : 'projects'} available</strong>
            <p>Choose a project to pin it here and see its issues.</p>
            <button onClick={() => setPicking(true)}>Browse your Linear projects</button>
          </div>
        : initialProgress === null
          ? <div className="stack-empty discovery" role="status">
              <strong>No projects visible in {workspace}</strong>
              <p>Check your workspace and team access in Linear. Archived projects aren’t shown.</p>
              {!props.catalogFailed && <button disabled={props.refreshing} onClick={props.refresh}>
                {props.refreshing ? 'Checking…' : 'Check again'}
              </button>}
            </div>
          : props.refreshing && <div className="stack-empty" role="status">
              Loading Linear projects…{initialProgress > 0 && ` ${initialProgress} found so far.`}
            </div>)}
    </ProjectStack>
  </div>
}
