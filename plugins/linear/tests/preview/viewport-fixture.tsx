import { useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { projectTree } from '../../src/data/tree'
import type { Issue } from '../../src/data/types'
import { ProjectStack } from '../../src/view/ProjectStack'
import type { Positions } from '../../src/view/Monitor'
import type { StackJump, StackSection } from '../../src/view/stackLayout'
import '../../src/view/theme.css'
import '../../src/view/projects.css'

const many = new URLSearchParams(location.search).has('many')
const positions: Positions = { normal: null, search: null }
const jumpTarget = many ? { projectId: 'p-89', issueId: 'p-89-i-79' } : { projectId: 'p-0', issueId: 'p-0-i-9000' }
const noop = () => {}
const loadDescription = async () => Array.from({ length: 65 }, (_, i) => 'Description paragraph ' + i).join('\n\n')

function fixture(): StackSection[] {
  return Array.from({ length: many ? 100 : 1 }, (_, p) => {
    const id = 'p-' + p
    const issues: Issue[] = Array.from({ length: many ? 100 : 10_000 }, (_, i) => ({
      id: id + '-i-' + i, key: 'DEMO-' + (i + 1), title: i === 79 && p === 89 ? 'Special needle' : 'Ticket ' + p + '/' + i,
      projectId: id, parent: null, status: 'Todo', statusType: null,
    }))
    return {
      project: { id, name: 'Fixture project ' + p, key: 'PROJECT-' + p },
      pinned: true, counts: { waiting: 0, working: 0 }, tree: projectTree(issues), folds: {}, byIssue: new Map(), direct: [],
      loading: false, updatedAt: null, error: null, changeFold: noop, pin: noop, retry: noop, start: noop, open: noop,
      external: noop, details: loadDescription,
    }
  })
}

function Fixture() {
  const [jump, setJump] = useState<StackJump | null>(null)
  const [query, setQuery] = useState('')
  const [inserted, setInserted] = useState(0)
  const [updated, setUpdated] = useState(false)
  const base = useMemo(() => updated ? fixture().map(section => ({
    ...section, details: async () => 'Updated description',
  })) : fixture(), [updated])
  const sections = useMemo(() => {
    if (!inserted) return base
    const first = base[0]!
    const issues = [...first.tree!.byId.values()].map(branch => branch.issue)
    const extra: Issue[] = Array.from({ length: inserted }, (_, i) => ({
      ...issues[0]!, id: 'inserted-' + i, key: 'ADD' + i + '-0', title: 'Inserted issue ' + i,
    }))
    return [{ ...first, tree: projectTree([...extra, ...issues]) }, ...base.slice(1)]
  }, [base, inserted])
  return <div className="projects-monitor">
    <header className="monitor-head">
      <button onClick={() => setJump({ ...jumpTarget })}>Jump far</button>
      <button onClick={() => setInserted(value => value + 1)}>Insert above</button>
      <button onClick={() => setUpdated(true)}>Replace loader</button>
      <input type="search" aria-label="Filter stack" value={query} onChange={event => {
        positions.search = null
        setJump(null)
        setQuery(event.target.value)
      }}/>
    </header>
    <ProjectStack sections={sections} all={false} query={query} jump={jump} positions={positions}
      saveAnchor={noop} locked={{}}>{null}</ProjectStack>
  </div>
}

createRoot(document.getElementById('root')!).render(<Fixture/>)
