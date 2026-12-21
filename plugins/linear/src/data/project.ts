import { isUuid } from './parse'
import { LinearReadError, loadCatalog, loadProject } from './reader'
import type { Reader } from './reader'
import type { ProjectTree } from './tree'
import type { Catalog } from './types'

export type ProjectPage = {
  tree: ProjectTree | null
  updatedAt: string | null
  loading: boolean
  error: string | null
  retryProject: string | null
}

export type ProjectSnapshot = {
  catalog: Catalog | null
  catalogLoading: boolean
  catalogError: string | null
  pages: ReadonlyMap<string, ProjectPage>
  selectedProject: string | null
  visible: boolean
  denied: boolean
}

export type ProjectController = {
  getSnapshot(): ProjectSnapshot
  subscribe(listener: () => void): () => void
  setDisplayed(ids: readonly string[]): void
  setVisible(visible: boolean): void
  select(id: string | null): void
  refresh(): Promise<void>
  retry(id: string): Promise<void>
  switchReader(reader: Reader): void
  dispose(): void
}

type Generation = {
  reader: Reader
  abort: AbortController
  catalogRead: Promise<void> | null
  projectReads: Map<string, Promise<void>>
}

const refreshInterval = 300_000
const emptyPage: ProjectPage = { tree: null, updatedAt: null, loading: false, error: null, retryProject: null }

function generation(reader: Reader): Generation {
  return { reader, abort: new AbortController(), catalogRead: null, projectReads: new Map() }
}

function readMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Could not read Linear. Try again.'
}

export function createProjectController(reader: Reader, progress?: (count: number) => void): ProjectController {
  const listeners = new Set<() => void>()
  const pages = new Map<string, ProjectPage>()
  let current = generation(reader)
  let allowed = new Set<string>()
  let displayed = new Set<string>()
  let timer: ReturnType<typeof setInterval> | undefined
  let disposed = false
  let snapshot: ProjectSnapshot = {
    catalog: null, catalogLoading: false, catalogError: null, pages: new Map(),
    selectedProject: null, visible: false, denied: false,
  }

  function publish(patch: Partial<ProjectSnapshot> = {}) {
    const visiblePages = new Map<string, ProjectPage>()
    for (const id of displayed) {
      const page = pages.get(id)
      if (page) visiblePages.set(id, page)
    }
    snapshot = { ...snapshot, ...patch, pages: visiblePages }
    for (const listener of listeners) listener()
  }

  function invalidate(replacement = current.reader) {
    current.abort.abort()
    current = generation(replacement)
    for (const [id, page] of pages) {
      if (page.loading) pages.set(id, { ...page, loading: false })
    }
  }

  function accept(source: Generation) {
    return current === source && !source.abort.signal.aborted
  }

  function stopTimer() {
    clearInterval(timer)
    timer = undefined
  }

  function startTimer() {
    if (timer === undefined) timer = setInterval(() => { void refresh() }, refreshInterval)
  }

  function deny(error: LinearReadError) {
    invalidate()
    stopTimer()
    pages.clear()
    allowed.clear()
    publish({
      denied: true, catalog: null, catalogLoading: false, catalogError: error.message, selectedProject: null,
    })
  }

  async function readProject(id: string, source: Generation) {
    const prior = pages.get(id) ?? emptyPage
    let removed = false
    const displayedReader: Reader = {
      identity: source.reader.identity,
      read(request, signal) {
        // A removal can be temporary. Check at each dispatch so a re-included
        // project can reuse the page that was already in flight.
        if (displayed.has(id)) return source.reader.read(request, signal)
        removed = true
        return Promise.reject(new DOMException('This project is no longer displayed.', 'AbortError'))
      },
    }
    try {
      const tree = await loadProject(displayedReader, id, source.abort.signal)
      if (!accept(source)) return
      if (displayed.has(id)) pages.set(id, { ...emptyPage, tree, updatedAt: new Date().toISOString() })
      else pages.set(id, { ...prior, loading: false })
    } catch (error) {
      if (!accept(source)) return
      if (error instanceof LinearReadError && error.kind === 'denied') {
        deny(error)
        return
      }
      pages.set(id, !removed && displayed.has(id)
        ? { ...prior, loading: false, error: readMessage(error), retryProject: id }
        : { ...prior, loading: false })
    } finally {
      if (accept(source)) {
        source.projectReads.delete(id)
        if (displayed.has(id)) {
          if (removed) void retry(id)
          else publish()
        }
      }
    }
  }

  function retry(id: string): Promise<void> {
    if (disposed || !snapshot.visible || snapshot.denied || snapshot.catalogLoading || !allowed.has(id) || !displayed.has(id)) {
      return Promise.resolve()
    }
    const source = current
    const active = source.projectReads.get(id)
    if (active) return active
    const pending = Promise.resolve().then(() => {
      if (accept(source) && displayed.has(id)) return readProject(id, source)
      if (accept(source)) {
        source.projectReads.delete(id)
        const page = pages.get(id)
        if (page) pages.set(id, { ...page, loading: false })
      }
    })
    source.projectReads.set(id, pending)
    pages.set(id, { ...(pages.get(id) ?? emptyPage), loading: true, error: null, retryProject: null })
    publish()
    return pending
  }

  async function readCatalog(source: Generation) {
    let catalogRefreshed = false
    try {
      // Report progress on first load, but never treat partial pages as the verified catalog.
      const catalog = await loadCatalog(source.reader, source.abort.signal, projectsRead => {
        if (accept(source) && !snapshot.catalog) progress?.(projectsRead)
      })
      if (!accept(source)) return
      allowed = new Set(catalog.projects.map(project => project.id))
      for (const id of pages.keys()) {
        if (!allowed.has(id)) pages.delete(id)
      }
      const selectedProject = snapshot.selectedProject && allowed.has(snapshot.selectedProject) ? snapshot.selectedProject : null
      catalogRefreshed = true
      publish({ catalog, catalogLoading: false, catalogError: null, selectedProject })
    } catch (error) {
      if (!accept(source)) return
      if (error instanceof LinearReadError && error.kind === 'denied') {
        deny(error)
        return
      }
      publish({ catalogLoading: false, catalogError: readMessage(error) })
    } finally {
      source.catalogRead = null
    }
    if (!accept(source)) return
    const toLoad = [...displayed].filter(id => {
      const page = pages.get(id)
      return catalogRefreshed || !page?.tree || page.error !== null
    })
    await Promise.all(toLoad.map(retry))
  }

  function refresh(): Promise<void> {
    if (disposed || !snapshot.visible || snapshot.denied) return Promise.resolve()
    if (current.catalogRead) return current.catalogRead
    invalidate()
    const source = current
    const pending = Promise.resolve().then(() => readCatalog(source))
    source.catalogRead = pending
    publish({ catalogLoading: true, catalogError: null })
    return pending
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    setDisplayed(ids) {
      if (disposed) return
      const next = new Set(ids.filter(isUuid).map(id => id.toLowerCase()))
      const added = [...next].filter(id => !displayed.has(id))
      if (added.length === 0 && [...displayed].every(id => next.has(id))) return
      displayed = next
      publish()
      for (const id of added) void retry(id)
    },
    setVisible(visible) {
      if (disposed || snapshot.visible === visible) return
      if (!visible) {
        invalidate()
        stopTimer()
        publish({ visible: false, catalogLoading: false })
        return
      }
      snapshot = { ...snapshot, visible: true }
      if (snapshot.denied) publish()
      else {
        startTimer()
        void refresh()
      }
    },
    select(id) {
      if (disposed || snapshot.denied) return
      const selected = isUuid(id) ? id.toLowerCase() : null
      const selectedProject = selected && (!snapshot.catalog || allowed.has(selected)) ? selected : null
      if (selectedProject !== snapshot.selectedProject) publish({ selectedProject })
    },
    refresh,
    retry,
    switchReader(next) {
      if (disposed || current.reader === next) return
      invalidate(next)
      pages.clear()
      allowed.clear()
      displayed.clear()
      publish({
        catalog: null, catalogLoading: false, catalogError: null, selectedProject: null, denied: false,
      })
      if (snapshot.visible) {
        startTimer()
        void refresh()
      }
    },
    dispose() {
      disposed = true
      current.abort.abort()
      stopTimer()
      listeners.clear()
    },
  }
}
