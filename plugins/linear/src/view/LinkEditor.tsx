import { useEffect, useId, useState } from 'react'
import { Check, X } from 'lucide-react'
import type { Catalog, IssueMatch } from '../data/types'
import type { LinkBook, LinkEdit } from '../links/types'
import { ProjectPicker, lookupKey } from './ProjectPicker'
import { TicketChip } from './TicketChip'
import './linkEditor.css'

type Destination = Pick<LinkEdit, 'primary' | 'related' | 'directProjectId'>
export type EditorProps = {
  family: { root: string }
  catalog: Catalog
  current: (Destination & { revision: number }) | null
  reason?: string | undefined
  matches: readonly IssueMatch[]
  suggestions: readonly { issue: IssueMatch, reason: string }[]
  lookup: (key: string, signal: AbortSignal) => Promise<IssueMatch[]>
  save: (edit: LinkEdit) => Promise<LinkBook>
  cancel: () => void
}
const empty: Destination = { primary: null, directProjectId: null, related: [] }

function IssueSearch({ catalog, lookup, add, excluded, suggestions }: Pick<EditorProps, 'catalog' | 'lookup' | 'suggestions'>
  & { add: (issue: IssueMatch) => void, excluded: Set<string> }) {
  const [input, setInput] = useState('')
  const [result, setResult] = useState<{ query: string, rows: IssueMatch[], failed?: boolean } | null>(null)
  const [retry, setRetry] = useState(0)
  const [selected, setSelected] = useState(-1)
  const list = useId()
  const query = lookupKey(input, catalog)
  useEffect(() => {
    setResult(null)
    if (!query) return
    const controller = new AbortController()
    lookup(query, controller.signal).then(rows => {
      if (controller.signal.aborted) return
      setResult({ query, rows })
    }, () => { if (!controller.signal.aborted) setResult({ query, rows: [], failed: true }) })
    return () => controller.abort()
  }, [query, lookup, retry])

  const loaded = query && result?.query === query ? result : null
  const found = loaded?.rows.map(issue => ({ issue, reason:
    catalog.projects.find(project => project.id === issue.projectId)?.name ?? 'No project' }))
  const choices = (input.trim() ? found ?? [] : suggestions).filter(({ issue }) => !excluded.has(issue.id))
  function choose(issue: IssueMatch) {
    add(issue)
    setInput('')
    setSelected(-1)
  }
  return <div className="project-picker">
    <div className="picker-search">
      <input type="text" aria-label="Find an issue" role="combobox" autoComplete="off"
        placeholder="Issue key, number or link" value={input} aria-controls={list}
        aria-expanded={!!choices.length} aria-autocomplete="list"
        aria-activedescendant={choices[selected] ? list + selected : undefined}
        onChange={e => { setInput(e.target.value); setSelected(-1) }}
        onKeyDown={e => {
          const n = choices.length
          if (!n || e.nativeEvent.isComposing) return
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            setSelected(e.key === 'ArrowDown' ? (selected+1)%n : selected < 1 ? n-1 : selected-1)
          } else if (e.key === 'Enter') {
            e.preventDefault()
            const item = choices[selected] ?? (n === 1 ? choices[0] : undefined)
            if (item) choose(item.issue)
          }
        }}/>
    </div>
    <div role="listbox" id={list} aria-label="Issues">
      {choices.map(({ issue, reason }, index) => <button key={issue.id} type="button" id={list + index}
        role="option" tabIndex={-1} aria-selected={selected === index} onClick={() => choose(issue)}>
        <span>{issue.title}<small>{reason}</small></span><TicketChip ticket={issue}/>
      </button>)}
    </div>
    {loaded?.failed && <p role="alert">Issue lookup failed. <button type="button"
      onClick={() => setRetry(value => value + 1)}>Retry</button></p>}
    {query && !loaded && <p role="status">Looking up issues…</p>}
    {!choices.length && loaded && !loaded.failed && <p role="status">No other matches.</p>}
    {input.trim() && !query && <p>Enter a number, issue key or a link in this workspace.</p>}
  </div>
}

export function LinkEditor({ family, catalog, matches, current, suggestions, reason, lookup, save, cancel }: EditorProps) {
  const [mode, setMode] = useState<'Project' | 'Issue'>(current?.primary || (!current && suggestions.length) ? 'Issue' : 'Project')
  const [filters, setFilters] = useState({ mine: true, working: false })
  const [draft, setDraft] = useState<Destination | null>(null)
  const [revision] = useState(current?.revision ?? 0)
  const [chosen, setChosen] = useState<IssueMatch[]>([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<'failed' | 'conflict' | null>(null)
  const conflict = error === 'conflict' || (current?.revision ?? 0) !== revision
  const { primary, directProjectId, related } = draft ?? current ?? empty
  const ids = primary ? [primary, ...related] : related
  const add = (issue: IssueMatch) => {
    setChosen(previous => [...previous, issue])
    setDraft({ primary: primary ?? issue.id, directProjectId: null, related: primary ? [...related, issue.id] : [] })
  }
  async function apply() {
    if (!draft || saving || conflict) return
    setSaving(true)
    setError(null)
    try {
      await save({ ...draft, root: family.root, expectedRevision: revision })
      cancel()
    } catch (e) {
      setSaving(false)
      setError((e as {code?: string} | null)?.code === 'conflict' ? 'conflict' : 'failed')
    }
  }
  return <div className="link-editor">
    {reason && !draft && <p>{reason}</p>}
    {directProjectId && <div className="link-row">
      <Check size={15} aria-hidden/>
      <strong>{catalog.projects.find(p => p.id === directProjectId)?.name ?? 'Unavailable project'}</strong>
    </div>}
    {ids.map(id => {
      const issue = [...chosen, ...matches].find(m => m.id === id)
      return <div className="link-row link-issue" key={id}>
        <span>{id === primary ? 'Primary' : 'Related'}</span>
        {issue && <TicketChip ticket={issue}/>}
        <strong>{issue?.title ?? 'Unavailable issue'}</strong>
        {id !== primary && <>
          <button type="button" aria-label={'Make ' + (issue?.key ?? 'issue') + ' primary'} disabled={!issue}
            onClick={() => setDraft({ primary:id, directProjectId:null, related:ids.filter(i => i !== id) })}>Make primary</button>
          <button type="button" aria-label={'Remove ' + (issue?.key ?? 'issue')}
            onClick={() => setDraft({ primary, directProjectId:null, related:related.filter(i => i !== id) })}><X aria-hidden size={15}/></button>
        </>}
      </div>
    })}
    {draft && !directProjectId && !primary && <p>This session will stay unlinked until you link it again.</p>}
    <div className="link-mode" role="group" aria-label="Link destination">
      {(['Project','Issue'] as const).map(type => <button type="button" key={type}
        aria-pressed={type === mode} onClick={() => setMode(type)}>{type}</button>)}
    </div>
    {mode === 'Project' ? <>
      {primary && <p>Choosing a project replaces the issue links.</p>}
      <ProjectPicker catalog={catalog} filters={filters} setFilters={setFilters}
        pins={[]} lookup={lookup} dismiss={cancel}
        choose={({project}) => setDraft({ ...empty, directProjectId:project.id })} />
    </> : <>
      {primary && <p>Add a related issue, then make it primary to move this session.</p>}
      <IssueSearch catalog={catalog} lookup={lookup} suggestions={suggestions} add={add} excluded={new Set(ids)} />
    </>}
    {conflict && <p role="alert">The links changed. Close and reopen to review the latest version.</p>}
    {error === 'failed' && <p role="alert">Couldn’t save the link. Check access and try again.</p>}
    <footer>
      {(primary || directProjectId) && <button type="button" disabled={saving} onClick={() => setDraft(empty)}>Unlink</button>}
      <button type="button" disabled={saving} onClick={cancel}>Cancel</button>
      <button type="button" disabled={!draft || saving || conflict} onClick={apply}>Save</button>
    </footer>
  </div>
}
