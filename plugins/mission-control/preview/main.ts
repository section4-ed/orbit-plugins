/**
 * The sample preview: a stand-in for Orbit's plugin bridge, so the real view (src/orbit/main.tsx) runs in a browser on
 * sample cards. Opening a session stands for answering it: a wait goes back to work and landed output is seen. Query:
 * `theme=light`, `kind=action` (Home's action, on the search session), `reset` (forget saved points).
 */
import type { ProjectCall, SavedRecords, ViewEntry } from '../sdk/orbit-projects-v0.0.2'
import { familyOf, SAMPLE, type SampleFamily } from './fixtures'

const STORAGE_KEY = 'mission-control-preview'
const query = new URLSearchParams(location.search)
if (query.has('reset')) localStorage.removeItem(STORAGE_KEY)

const start = Date.now()
const families: SampleFamily[] = SAMPLE.map((f) => ({ ...f }))
let revision = 1
const identity = { workspaceId: '00000000-0000-4000-8000-000000000001', userId: '00000000-0000-4000-8000-000000000002', workspaceSlug: 'preview' }

const saved = (): SavedRecords => {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as SavedRecords | null
    if (value && typeof value.revision === 'number') return value
  } catch {
    // A broken save starts over.
  }
  return { revision: 0, book: { entries: {} } }
}

const snapshot = () => {
  const now = Date.now()
  return { identity, revision, families: families.map((f) => familyOf(f, start, now)) }
}

/** Shifts a family to a new state as of now (its `ago` measured from the preview's start). */
const shift = (f: SampleFamily, change: Partial<SampleFamily>) => {
  Object.assign(f, { done: false, unread: false, waitingLabel: undefined, ...change, ago: (start - Date.now()) / 60_000 })
  revision++
}

/** The sample's own life: work lands, new asks come in, so the field moves without a click. */
const SCRIPT: ((fs: SampleFamily[]) => void)[] = [
  (fs) => shift(fs.find((f) => f.root === 'billing')!, { activity: 'idle', done: true, unread: true }),
  (fs) => shift(fs.find((f) => f.root === 'sweeper')!, { activity: 'waiting', waitingLabel: 'Approval' }),
  (fs) => shift(fs.find((f) => f.root === 'billing')!, { activity: 'working', stepLine: 'Run pnpm typecheck' }),
]
let beat = 0
setInterval(() => SCRIPT[beat++ % SCRIPT.length]!(families), 20_000)

// Costs rise while sessions work: each read is a new revision, as Orbit's are when a card's cost changes.
setInterval(() => revision++, 5_000)

async function call(...[method, input]: ProjectCall): Promise<unknown> {
  switch (method) {
    case 'connect': {
      const records = saved()
      return { ...records, provider: 'claude', identity, sessions: snapshot(), capabilities: [], ...(query.get('kind') === 'action' && { sessionRef: 'search' }) }
    }
    case 'snapshot':
      return snapshot()
    case 'save': {
      const records = input as SavedRecords
      if (records.revision !== saved().revision) throw new Error('conflict')
      const next = { ...records, revision: records.revision + 1 }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
      return next.revision
    }
    case 'open': {
      const ref = (input as { ref: string }).ref
      const f = families.find((o) => o.root === ref || ref.startsWith(`${o.root}:`))
      if (f?.activity === 'waiting') shift(f, { activity: 'working' })
      else if (f?.unread) shift(f, { activity: 'idle' })
      console.info('[preview] open', ref)
      return undefined
    }
    case 'close':
      console.info('[preview] close')
      return undefined
    default:
      throw new Error('denied')
  }
}

const theme = query.get('theme') === 'light' ? { mode: 'light', background: '#ffffff', foreground: '#1a1a1a' } : { mode: 'dark', background: '#181818', foreground: '#dfdfdf' }
const entry: ViewEntry = query.get('kind') === 'action' ? { kind: 'action', token: 'preview', theme } : { kind: 'tab', theme }

Object.defineProperty(window, 'orbitPlugin', {
  value: {
    views: {
      onOpen(receive: (entry: ViewEntry) => void) {
        queueMicrotask(() => receive(entry))
        return () => {}
      },
    },
    projects: { call },
    extensions: { setLabels: async () => {} },
  },
})

await import('../src/orbit/main')
