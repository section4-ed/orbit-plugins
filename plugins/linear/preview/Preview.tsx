import { useCallback, useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react'
import { isRecord, isUuid } from '../src/data/parse'
import { sameIdentity, type LinkBook, type LinkEntry, type Snapshot } from '../src/links/types'
import { LinkDialog } from '../src/view/LinkDialog'
import { Projects } from '../src/view/Projects'
import { defaults } from '../src/view/preferences'
import { createModel, type ProjectsModel } from '../src/view/state'
import { Conversation, type Destination } from './Conversation'
import { Home, RenameDialog } from './Home'
import { PreviewBar, type Page, type Theme } from './PreviewBar'
import { sampleIdentity, sampleIssueIds, sampleProjectIds } from './fixtures'
import { createSampleReads, type SampleReadSnapshot } from './reads'
import { sampleLinkBook, sampleSessionRefs, sampleSessions, withSampleActivity } from './sessions'
import { previewStorage } from './storage'
import type { SampleEvent } from './controls'
import './shell.css'

const initialPage = (): Page => window.location.hash === '#home' ? 'home' : 'linear'
type Storage = ReturnType<typeof previewStorage>
type Overlay = { kind: 'link' | 'rename', root: string }

function localTitles(storage: Storage) {
  const saved = storage.read('titles')
  return new Map(isRecord(saved) ? Object.entries(saved).filter((entry): entry is [string, string] =>
    typeof entry[1] === 'string' && !!entry[1].trim()) : [])
}

function withLocalTitles(snapshot: Snapshot, storage: Storage): Snapshot {
  const titles = localTitles(storage)
  return { ...snapshot, families: snapshot.families.map(family => ({
    ...family, members: family.members.map(member => {
      const title = titles.get(member.ref)
      return member.ref === family.root && title ? { ...member, title } : member
    }),
  })) }
}

function linkSource(value: unknown): value is LinkEntry['source'] {
  return value === 'manual' || value === 'launch' || value === 'title'
    || value === 'branch' || value === 'worktree' || value === 'message'
}

function storedLinkBook(storage: Storage, seed: LinkBook): LinkBook {
  const saved = storage.read('links')
  if (!isRecord(saved) || !isRecord(saved.entries)) return seed
  const entries = new Map(Object.entries(seed.entries))
  for (const [root, entry] of Object.entries(saved.entries)) {
    if (!isRecord(entry) || (entry.primary !== null && !isUuid(entry.primary))
      || (entry.directProjectId !== null && !isUuid(entry.directProjectId))
      || (entry.primary && entry.directProjectId)
      || !Array.isArray(entry.related) || !entry.related.every(isUuid)
      || !linkSource(entry.source) || typeof entry.order !== 'number' || !Number.isFinite(entry.order)
      || typeof entry.revision !== 'number' || !Number.isSafeInteger(entry.revision) || entry.revision < 0) continue
    const { primary, directProjectId, related, source, order, revision } = entry
    const target = primary === null ? { primary, directProjectId } : { primary, directProjectId: null }
    entries.set(root, { ...target, related, source, order, revision })
  }
  return { ...seed, entries: Object.fromEntries(entries) }
}

export function Preview({ reads, onDestination }: {
  reads?: ReturnType<typeof createSampleReads>
  onDestination?: (destination: Destination) => void
}) {
  const [source] = useState(() => reads ?? createSampleReads())
  const [stores] = useState(() => new Map<string, Storage>())
  const [resetCount, advance] = useState(0)
  const [page, setPage] = useState(initialPage)
  useSyncExternalStore(source.subscribe, () => source.getSnapshot().revision)
  const readState = source.getSnapshot()
  const identity = readState.reader.identity
  const scope = identity.workspaceId + '.' + identity.userId
  let storage = stores.get(scope)
  if (!storage || !storage.isCurrent()) {
    storage = previewStorage(identity)
    stores.set(scope, storage)
  }
  const scopedStorage = storage

  useEffect(() => scopedStorage.subscribeReset(() => advance(value => value + 1)), [scopedStorage])

  useEffect(() => {
    const changed = () => setPage(initialPage())
    window.addEventListener('hashchange', changed)
    return () => window.removeEventListener('hashchange', changed)
  }, [])

  function navigate(next: Page) {
    setPage(next)
    window.history.replaceState(null, '', next === 'home' ? '#home' : window.location.pathname + window.location.search)
  }

  return <SampleScope key={scope + '.' + scopedStorage.generation + '.' + resetCount}
    readState={readState} storage={scopedStorage} page={page} navigate={navigate}
    record={onDestination} onReadEvent={event => {
      if (event === 'reset') {
        scopedStorage.reset()
        advance(value => value + 1)
      }
      source.run(event)
    }}/>
}

function SampleScope({ readState, storage, page, navigate, record, onReadEvent }: {
  readState: SampleReadSnapshot
  storage: Storage
  page: Page
  navigate: (page: Page) => void
  record: ((destination: Destination) => void) | undefined
  onReadEvent: (event: 'move' | 'insert' | 'deny' | 'account' | 'reset') => void
}) {
  const [destination, setDestination] = useState<Destination | null>(null)
  const [overlay, setOverlay] = useState<Overlay | null>(null)
  const [theme, setTheme] = useState<Theme>(() => storage.read('theme') === 'light' ? 'light' : 'dark')
  const [model] = useState(() => {
    const { reader } = readState
    const identity = reader.identity
    const now = Date.now()
    function open(next: Destination) {
      record?.(next)
      setDestination(next)
    }
    const seed = sampleLinkBook(identity, now)
    const scopedModel = createModel({
      reader, sessions: withLocalTitles(sampleSessions(identity, now), storage), book: storedLinkBook(storage, seed),
      readBook: () => storedLinkBook(storage, seed),
      preferences: {
        defaults: defaults(sameIdentity(identity, sampleIdentity) ? [sampleProjectIds.reporting, sampleProjectIds.developer] : []),
        read: () => storage.read('preferences'),
        write: value => storage.write('preferences', value),
        readAnchor: () => storage.read('anchor'),
        writeAnchor: value => storage.write('anchor', value),
      },
      saveBook: book => storage.write('links', book),
      openSession: async (ref, returnKey) => open({ kind: 'conversation', ref, returnKey }),
      openExternal: async url => open({ kind: 'external', url }),
      requestStart: async target => {
        const { monitor } = scopedModel.getSnapshot()
        const project = monitor.sections.find(section => section.project.id === target.projectId)
        if (!project) return
        const issue = target.issueId ? project.tree?.byId.get(target.issueId)?.issue : undefined
        open({ kind: 'start', target, projectName: project.project.name, issue })
      },
    })
    return scopedModel
  })
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot)
  const { denied, revision } = readState
  const lookup = useCallback<ProjectsModel['lookup']>((key, signal) => model.lookup(key, signal), [model, revision])

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])
  useEffect(() => () => model.dispose(), [model])
  useEffect(() => {
    if (denied) {
      model.revoke()
      setDestination(null)
      setOverlay(null)
    } else if (revision) void model.refresh()
  }, [denied, revision, model])

  useEffect(() => {
    setOverlay(null)
    setDestination(null)
  }, [page])

  const close = () => setOverlay(null)
  const edit = (root: string) => setOverlay({ kind: 'link', root })
  const renaming = overlay?.kind === 'rename' && state.sessions.families.find(family => family.root === overlay.root)
    ?.members.find(member => member.ref === overlay.root)

  function rename(root: string, title: string) {
    const titles = localTitles(storage)
    titles.set(root, title)
    if (!storage.write('titles', Object.fromEntries(titles))) return
    model.setSessions(withLocalTitles({ ...state.sessions, revision: state.sessions.revision + 1 }, storage))
    close()
  }

  function event(action: SampleEvent) {
    if (action === 'working' || action === 'waiting' || action === 'idle') {
      model.setSessions(withSampleActivity(state.sessions, sampleSessionRefs.mobile, action))
    } else {
      onReadEvent(action)
      if (action === 'move' && (page === 'home' || destination !== null)) {
        model.recheckCachedIssue(sampleIssueIds.migrateEndpoints)
      }
    }
  }

  return <div className="preview-shell">
    <PreviewBar account={readState.account} page={page} theme={theme}
      setTheme={value => { if (storage.write('theme', value)) setTheme(value) }}
      navigate={next => { close(); setDestination(null); navigate(next) }} onEvent={event}/>
    {denied || state.denied
      ? <main className="preview-page"><p role="alert">Linear access is unavailable.</p></main>
      : <>
        {destination ? <Conversation destination={destination} sessions={state.sessions} back={() => setDestination(null)}/>
          : page === 'linear' ? <Projects model={model} edit={edit} lookup={lookup} connection={{
            provider: sameIdentity(readState.reader.identity, sampleIdentity) ? 'codex' : 'claude',
            async change() { onReadEvent('account'); return 'changed' },
          }}/>
          : <Home state={state} model={model} edit={edit} rename={root => setOverlay({ kind: 'rename', root })}/>}
        {overlay?.kind === 'link' && <LinkDialog key={overlay.root} root={overlay.root} model={model}
          lookupRevision={revision} close={close}/>}
        {renaming && <RenameDialog key={renaming.ref} title={renaming.title}
          rename={title => rename(renaming.ref, title)} close={close}/>}
      </>}
  </div>
}
