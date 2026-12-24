import { isRestored, type ProjectCache } from '../data/cache'
import { applyLinkEdit, inferLinks, linkEntry } from '../links/book'
import { detectCandidates, type CandidateSource } from '../links/candidates'
import { collectMatchEvidence, place, preparePlacement, type Placement, type FreshPage } from '../links/placement'
import { familyMatchesIdentity, sameIdentity, type LinkBook, type LinkEdit, type SessionRef, type Snapshot } from '../links/types'
import { verifyIssueUrl } from '../data/parse'
import { createProjectController } from '../data/project'
import { LinearReadError, loadCatalog, loadIssueDetail, lookup, resolve, type Reader } from '../data/reader'
import { projectTree, type ProjectTree } from '../data/tree'
import type { Catalog, Identity, IssueMatch } from '../data/types'
import type { EditorProps } from './LinkEditor'
import type { MonitorProps, Positions } from './Monitor'
import type { Choice } from './ProjectPicker'
import { decodePreferences, type Preferences } from './preferences'
import { readAnchor, type Anchor } from './scroll'
import type { Card } from './search'
import { visibleProjects } from './stack'

export type Target = { account: Identity; projectId: string; issueId?: string }

export type Services = {
  reader: Reader
  cache?: ProjectCache
  sessions: Snapshot
  book: LinkBook
  preferences: {
    defaults: Preferences
    read(): unknown
    write(value: Preferences): void
    readAnchor(): unknown
    writeAnchor(value: Anchor): void
  }
  readBook?(): LinkBook
  saveBook?(book: LinkBook): boolean | void
  flush?(): Promise<void>
  syncCards?(): Promise<void>
  openSession(ref: SessionRef, returnKey: string): Promise<void>
  openExternal(url: string): Promise<void>
  requestStart(target: Target): Promise<void>
}

const emptyCards = { working: 0, waiting: 0 }
const emptyFolds = Object.freeze({})
const candidateReason: Record<CandidateSource, string> = {
  title: 'Matched the session title',
  message: 'Matched the first instruction',
  worktree: 'Matched the session worktree',
  branch: 'Matched the session branch',
  created: 'Created during this session',
}

function linkReason(source: string | undefined) {
  if (source === 'manual') return 'Chosen manually'
  if (source === 'launch') return 'Chosen at launch'
  if (source && Object.hasOwn(candidateReason, source)) return candidateReason[source as CandidateSource]
}

export function createModel(services: Services) {
  const { reader, preferences } = services
  const identity = reader.identity
  // Page counts change only the loading hint. Never reconcile session links for progress.
  let projectsRead = 0
  const controller = createProjectController(reader, count => {
    if (disposed || denied || paused || projectsRead === count) return
    projectsRead = count
    snapshot = { ...snapshot, monitor: { ...snapshot.monitor, initialProgress: count } }
    for (const listener of listeners) listener()
  }, services.cache)
  const listeners = new Set<() => void>()
  const verified = new Map<string, IssueMatch | null>()
  const wrappers = new WeakMap<ProjectTree, FreshPage>()
  const checked = new WeakMap<FreshPage, Set<string>>()
  const settledKeys = new Set<string>()
  const attemptedKeys = new Set<string>()
  const attemptedIds = new Set<string>()
  const resolving = new Map<string, Promise<void>>()
  let book = scopeBook(services.book)
  let sessions = scopeSessions(services.sessions)
  let prefs = decodePreferences(preferences.read(), preferences.defaults)
  let query = ''
  let jump: MonitorProps['jump'] = null
  const lifetime = new AbortController()
  let access = new AbortController()
  let editorCatalog: Catalog | null = null
  let paused = true
  let denied = false
  let disposed = false
  let catalogLoading = false
  let actionError: string | null = null
  const positions: Positions = { normal: readAnchor(preferences.readAnchor()), search: null }

  function scopeBook(value: LinkBook) {
    return !value.identity || sameIdentity(value.identity, identity)
      ? { ...value, identity } : { identity, entries: {} }
  }

  function scopeSessions(value: Snapshot) {
    return !value.identity || sameIdentity(value.identity, identity)
      ? { ...value, identity, families: value.families.filter(family => familyMatchesIdentity(family, identity)) }
      : { identity, revision: value.revision, families: [] }
  }

  function replaceBook(value: LinkBook) {
    const scoped = scopeBook(value)
    if (services.saveBook?.(scoped) === false) return false
    book = scoped
    return true
  }

  function syncStoredBook() {
    if (!services.readBook) return
    const latest = scopeBook(services.readBook())
    const entries = Object.entries(latest.entries).filter(([root, entry]) =>
      entry.revision > (linkEntry(book, root)?.revision ?? -1))
    if (entries.length) book = { ...book, entries: { ...book.entries, ...Object.fromEntries(entries) } }
  }

  function revoke() {
    if (denied || disposed) return
    denied = true
    lifetime.abort()
    access.abort()
    editorCatalog = null
    verified.clear()
    sessions = { identity, revision: sessions.revision, families: [] }
    book = { identity, entries: {} }
    positions.normal = null
    query = ''
    jump = null
    positions.search = null
    positions.focusAnchor = undefined
    controller.setVisible(false)
    rebuild()
  }

  async function read<T>(operation: (signal: AbortSignal) => Promise<T>, signal = access.signal): Promise<T> {
    const combined = AbortSignal.any([signal, lifetime.signal])
    combined.throwIfAborted()
    try {
      const result = await operation(combined)
      combined.throwIfAborted()
      return result
    } catch (error) {
      if (!combined.aborted && error instanceof LinearReadError && error.kind === 'denied') revoke()
      throw error
    }
  }

  const lookupIssues = (key: string, signal: AbortSignal) => read(s => lookup(reader, key, s), AbortSignal.any([signal, access.signal]))
  const details = (id: string, signal: AbortSignal) => read(s => loadIssueDetail(reader, id, s), AbortSignal.any([signal, access.signal]))
    .then(value => value.description)

  function exact(id: string, signal = access.signal) {
    const existing = resolving.get(id)
    if (existing) return existing
    attemptedIds.add(id)
    const pending = read(s => resolve(reader, [id], s), signal).then(matches => {
      if (!signal.aborted) verified.set(id, matches[0] ?? null)
    }, () => { /* Preserve the last exact result through a transient failure. */ }).finally(() => {
      if (resolving.get(id) === pending) resolving.delete(id)
      if (!signal.aborted) rebuild()
    })
    resolving.set(id, pending)
    return pending
  }

  function inferByKey(key: string) {
    attemptedKeys.add(key)
    const signal = access.signal
    void read(s => lookup(reader, key, s)).then(matches => {
      if (signal.aborted) return
      settledKeys.add(key)
      for (const issue of matches) {
        if (!verified.has(issue.id)) verified.set(issue.id, issue)
      }
      rebuild()
    }, () => { if (signal.aborted) attemptedKeys.delete(key) })
  }

  async function prepareEditor(root: SessionRef, signal: AbortSignal): Promise<Omit<EditorProps, 'cancel'>> {
    const family = sessions.families.find(item => item.root === root)
    if (!family) throw new Error('This session is unavailable.')
    syncStoredBook()
    const current = linkEntry(book, root) ?? null
    const candidates = detectCandidates(sessions.families, identity).get(root)
    const suggestions = [candidates?.automatic, ...candidates?.suggestions ?? []].filter(candidate => candidate !== null && candidate !== undefined)
    const ids = current?.primary ? [current.primary, ...current.related] : current?.related ?? []
    const pinned = prefs.pins.flatMap(id => [...controller.getSnapshot().pages.get(id)?.tree?.byId.values() ?? []]
      .map(branch => branch.issue)
      .filter(issue => !isRestored(issue) && (!verified.has(issue.id) || verified.get(issue.id)?.projectId === id)))
    const siblings = new AbortController()
    const [catalog, matches, found] = await read(s => Promise.all([
      loadCatalog(reader, s),
      resolve(reader, ids, s),
      Promise.all(suggestions.map(async candidate => {
        const results = candidate.scoped ? await lookup(reader, candidate.key, s) : pinned.filter(issue => issue.key === candidate.key)
        return results.map(issue => ({ issue, reason: candidateReason[candidate.source] }))
      })),
    ]), AbortSignal.any([signal, siblings.signal])).finally(() => siblings.abort())
    signal.throwIfAborted()
    editorCatalog = catalog
    const matchedById = new Map(matches.map(issue => [issue.id, issue]))
    for (const id of ids) verified.set(id, matchedById.get(id) ?? null)
    rebuild()

    return {
      family, catalog, current, matches, reason: linkReason(current?.source),
      suggestions: [...new Map(found.flat().map(option => [option.issue.id, option])).values()],
      lookup: (key, querySignal) => read(s => lookup(reader, key, s), AbortSignal.any([signal, querySignal])),
      async save(edit: LinkEdit) {
        if (edit.root !== root || !sessions.families.some(item => item.root === root)) {
          throw new Error('This session is unavailable.')
        }
        if (edit.directProjectId && !catalog.projects.some(project => project.id === edit.directProjectId)) {
          throw new Error('The selected project is unavailable.')
        }
        const selectedIds = [...new Set([edit.primary, ...edit.related].filter(id => id !== null))]
        const issues = await read(s => resolve(reader, selectedIds, s), signal)
        if (issues.length !== selectedIds.length) throw new Error('A selected issue is unavailable.')
        signal.throwIfAborted()
        syncStoredBook()
        const next = applyLinkEdit(book, edit, family.members[0]?.startedAt)
        if (!next || !replaceBook(next)) {
          rebuild()
          throw Object.assign(new Error('The links changed.'), { code: 'conflict' })
        }
        await services.flush?.()
        signal.throwIfAborted()
        for (const issue of issues) verified.set(issue.id, issue)
        rebuild()
        return book
      },
    }
  }

  function linkedIds(): Set<string> {
    return new Set(sessions.families.flatMap(({ root }) => {
      const entry = Object.hasOwn(book.entries, root) ? book.entries[root] : undefined
      return entry ? [...(entry.primary ? [entry.primary] : []), ...entry.related] : []
    }))
  }

  let updatePlacement: ReturnType<typeof preparePlacement>['update'] | undefined
  function reconcile() {
    updatePlacement = undefined
    if (!sessions.families.length) return place(sessions, book, [])
    const current = controller.getSnapshot()
    const pages: FreshPage[] = []
    for (const { tree } of current.pages.values()) {
      if (!tree) continue
      let page = wrappers.get(tree)
      if (!page) {
        page = { issues: [...tree.byId.values()].map(branch => branch.issue) }
        wrappers.set(tree, page)
      }
      pages.push(page)
    }
    const { matches, rechecks } = collectMatchEvidence(pages, verified, checked)
    if (!paused && !denied) {
      syncStoredBook()
      const pinned = new Set(prefs.pins)
      const exactMatches = [...verified.values()].filter(issue => issue !== null)
      const result = inferLinks(sessions, book, {
        identity,
        pinnedMatches: matches.filter(issue => !isRestored(issue) && issue.projectId && pinned.has(issue.projectId)
          && current.pages.get(issue.projectId)?.tree?.byId.has(issue.id)),
        verifiedMatches: exactMatches,
        settledKeys,
      })
      if (Object.entries(result.book.entries).some(([root, entry]) => book.entries[root] !== entry)) {
        replaceBook(result.book)
      }
      for (const key of result.lookups) {
        if (!attemptedKeys.has(key)) inferByKey(key)
      }
      for (const id of new Set([...rechecks, ...[...linkedIds()].filter(id => !attemptedIds.has(id))])) void exact(id)
    }
    const prepared = preparePlacement(sessions, book, matches)
    updatePlacement = prepared.update
    return prepared.placement
  }

  function shownTree(tree: ProjectTree | null, projectId: string) {
    if (!tree || !verified.size) return tree
    const visible = [...tree.byId.values()].map(branch => branch.issue).filter(issue => {
      const match = verified.get(issue.id)
      return match === undefined || match?.projectId === projectId
    })
    return visible.length === tree.byId.size ? tree : projectTree(visible)
  }

  function changePrefs(patch: Partial<Preferences>) {
    prefs = { ...prefs, ...patch }
    preferences.write(prefs)
    rebuild()
  }

  function setQuery(value: string) {
    if (value === query) return
    positions.search = null
    query = value
    jump = null
    rebuild()
  }

  function setAll(value: boolean) {
    jump = null
    changePrefs({ all: value })
  }

  function fold(projectId: string, id: string, expanded: boolean) {
    if (query.trim()) return
    jump = null
    changePrefs({ folds: { ...prefs.folds, [projectId]: { ...prefs.folds[projectId], [id]: expanded } } })
  }

  function togglePin(id: string) {
    if (jump?.projectId === id) jump = null
    changePrefs({ pins: prefs.pins.includes(id) ? prefs.pins.filter(pin => pin !== id) : [...prefs.pins, id] })
  }

  function choose({ project, issue }: Choice) {
    if (denied || !controller.getSnapshot().catalog?.projects.some(item => item.id === project.id)) return
    if (issue && issue.projectId !== project.id) return
    query = ''
    positions.search = null
    jump = issue ? { projectId: project.id, issueId: issue.id } : null
    if (issue && !verified.has(issue.id)) verified.set(issue.id, issue)
    if (issue) void exact(issue.id)
    if (prefs.pins.includes(project.id)) rebuild()
    else changePrefs({ pins: [...prefs.pins, project.id] })
  }

  function saveAnchor(anchor: Anchor) {
    if (!denied && !query.trim()) preferences.writeAnchor(anchor)
  }

  async function runAction(callback: () => Promise<void>) {
    if (denied || disposed) return
    try {
      await callback()
    } catch {
      if (denied || disposed) return
      actionError = 'Could not open that destination. Try again.'
      rebuild()
    }
  }

  function open(ref: SessionRef) {
    const root = sessions.families.find(family => family.members.some(member => member.ref === ref))?.root
    if (root) void runAction(() => services.openSession(ref, root))
  }

  function external(url: string) {
    if (!verifyIssueUrl(url, identity)) return
    void runAction(async () => {
      // A cached URL is not evidence in this activation. Verify just that issue
      // on demand before asking Orbit to consume the user's gesture.
      for (const { tree } of controller.getSnapshot().pages.values()) {
        if (!tree) continue
        for (const { issue } of tree.byId.values()) {
          if (issue.url !== url || !isRestored(issue)) continue
          // Leave time to cross the bridge before the preload's 15-second gesture expires.
          const deadline = performance.now() + 14_000
          const [fresh] = await read(s => resolve(reader, [issue.id], s))
          if (performance.now() >= deadline || fresh?.url !== url) throw new Error('The issue destination changed.')
          return services.openExternal(url)
        }
      }
      return services.openExternal(url)
    })
  }

  function start(projectId: string, issueId?: string) {
    const current = controller.getSnapshot()
    if (!current.catalog?.projects.some(project => project.id === projectId)) return
    if (issueId && !shownTree(current.pages.get(projectId)?.tree ?? null, projectId)?.byId.has(issueId)) return
    void runAction(() => services.requestStart({ account: identity, projectId, ...(issueId && { issueId }) }))
  }

  function makeSnapshot(placement = reconcile(), previous?: MonitorProps['sections']) {
    // Only activity patches reuse sections. Account, link, page and preference
    // changes go through full reconciliation with fresh section inputs.
    const prior = new Map(previous?.map(section => [section.project.id, section]))
    const unchanged = ({ family }: Card) => {
      const next = placement.byRoot.get(family.root)?.family
      if (next === family) return true
      if (!next || next.activity !== family.activity || next.members.length !== family.members.length) return false
      if (!linkEntry(book, family.root)?.order && next.members[0]?.startedAt !== family.members[0]?.startedAt) return false
      return family.members.every((member, i) => member.title === next.members[i]?.title)
    }
    const current = controller.getSnapshot()
    const catalog = denied ? null : current.catalog
    const projects = catalog ? visibleProjects(catalog, prefs, placement) : []
    const monitor: Omit<MonitorProps, 'connection'> = {
      catalog: catalog ?? { identity, projects: [], assignmentsAvailable: false },
      sections: projects.map(project => {
        const section = prior.get(project.id)
        if (section && section.direct.every(unchanged) && [...section.byIssue.values()].every(list => list.every(unchanged))) return section
        const page = current.pages.get(project.id)
        const cards = placement.byProject.get(project.id)
        const byIssue = new Map<string, Card[]>()
        for (const [id, families] of cards?.byIssue ?? []) {
          byIssue.set(id, families.map(family => ({ family, ticket: placement.byRoot.get(family.root)?.issue ?? undefined })))
        }
        for (const [id, related] of cards?.relatedByIssue ?? []) {
          byIssue.set(id, [...byIssue.get(id) ?? [], ...related.map(({ family }) => ({
            family, related: true, ticket: placement.byRoot.get(family.root)?.issue ?? undefined,
          }))])
        }
        return {
          project, tree: shownTree(page?.tree ?? null, project.id),
          loading: page?.loading ?? true, updatedAt: page?.updatedAt ? Date.parse(page.updatedAt) : null,
          error: page?.error ?? null, pinned: prefs.pins.includes(project.id), counts: cards?.counts ?? emptyCards,
          folds: prefs.folds[project.id] ?? emptyFolds, direct: cards?.direct.map(family => ({ family })) ?? [],
          byIssue, changeFold: (id, expanded) => fold(project.id, id, expanded),
          pin: () => togglePin(project.id), retry: () => { void controller.retry(project.id) },
          start, open, external, details,
        }
      }),
      query, setQuery, all: prefs.all, setAll, includeActive: prefs.includeActive,
      setIncludeActive: value => changePrefs({ includeActive: value }),
      filters: prefs.filters, setFilters: value => changePrefs({ filters: value }), pins: prefs.pins,
      running: placement.working, lookup: lookupIssues, choose, positions, saveAnchor, jump,
      refresh: () => { void refresh() }, refreshing: current.catalogLoading || (!catalog && !current.catalogError)
        || [...current.pages.values()].some(page => page.loading),
      initialProgress: catalog ? null : projectsRead, catalogFailed: !!current.catalogError,
    }
    if (previous && previous.length === monitor.sections.length && previous.every((section, i) => section === monitor.sections[i])) {
      monitor.sections = previous
    }
    return {
      monitor, placement, sessions, book, homeCatalog: editorCatalog ?? catalog, denied: denied || current.denied,
      actionError,
    }
  }

  // Include active links in the first paint even when their projects are unpinned.
  // Keep only projects still visible after matching against the current sessions.
  if (services.cache && controller.getSnapshot().catalog) {
    const auto = prefs.includeActive && sessions.families.some(family =>
      (family.activity === 'working' || family.activity === 'waiting') && linkEntry(book, family.root))
    controller.setDisplayed(auto ? [...prefs.pins, ...services.cache.projectIds] : prefs.pins)
  }
  let snapshot = makeSnapshot()
  controller.setDisplayed(snapshot.monitor.sections.map(({ project }) => project.id))
  function rebuild(placement?: Placement) {
    if (disposed) return
    snapshot = makeSnapshot(placement, placement && snapshot.monitor.sections)
    controller.setDisplayed(snapshot.monitor.sections.map(({ project }) => project.id))
    for (const listener of listeners) listener()
  }

  const unsubscribe = controller.subscribe(() => {
    const current = controller.getSnapshot()
    if (current.denied && !denied) {
      revoke()
      return
    }
    const refreshing = !catalogLoading && current.catalogLoading
    catalogLoading = current.catalogLoading
    if (refreshing && !denied) {
      projectsRead = 0
      attemptedKeys.clear()
      for (const id of linkedIds()) void exact(id)
    }
    rebuild()
  })

  async function refresh() {
    if (paused || denied || disposed) return
    await Promise.all([services.syncCards?.(), controller.refresh(), ...resolving.values()])
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    setVisible(visible: boolean) {
      if (disposed || denied || visible === !paused) return
      paused = !visible
      if (!visible) {
        access.abort()
        for (const id of resolving.keys()) attemptedIds.delete(id)
        resolving.clear()
      } else access = new AbortController()
      controller.setVisible(visible)
    },
    refresh, revoke, open, external, prepareEditor, lookup: lookupIssues,
    recheckCachedIssue(id: string) {
      if (denied || disposed) return
      if ([...snapshot.placement.byRoot.values()].some(({ issue }) => issue?.id === id)) {
        void exact(id, lifetime.signal)
      }
    },
    setSessions(next: Snapshot) {
      if (denied || disposed) return
      sessions = scopeSessions(next)
      if (!paused) syncStoredBook()
      rebuild(updatePlacement?.(sessions, book))
    },
    dispose() {
      if (disposed) return
      disposed = true
      lifetime.abort()
      access.abort()
      unsubscribe()
      controller.dispose()
      listeners.clear()
    },
  }
}

export type ProjectsModel = ReturnType<typeof createModel>
