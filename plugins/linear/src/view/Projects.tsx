import { useEffect, useMemo, useSyncExternalStore, type ReactElement } from 'react'
import { LiveCards } from './ProjectSection'
import { Monitor, type MonitorProps } from './Monitor'
import type { ProjectsModel } from './state'
import './projects.css'

export function Projects({ model, edit, lookup, connection }: {
  model: ProjectsModel
  edit?: (root: string) => void
  connection: MonitorProps['connection']
  lookup?: ProjectsModel['lookup']
}): ReactElement {
  const { monitor, denied, actionError } = useSyncExternalStore(model.subscribe, model.getSnapshot)
  useEffect(() => {
    function update() {
      model.setVisible(document.visibilityState !== 'hidden')
    }
    update()
    document.addEventListener('visibilitychange', update)
    return () => {
      document.removeEventListener('visibilitychange', update)
      model.setVisible(false)
    }
  }, [model])

  const withEditor = useMemo(() => {
    type Section = MonitorProps['sections'][number]
    const cache = new WeakMap<Section, Section>()
    return (section: Section) => {
      const previous = cache.get(section)
      if (previous) return previous
      const next = { ...section, edit }
      cache.set(section, next)
      return next
    }
  }, [edit])
  const sections = useMemo(() => edit ? monitor.sections.map(withEditor) : monitor.sections,
    [edit, monitor.sections, withEditor])
  if (denied) return <main className="stack-empty" role="alert">Linear access is unavailable.</main>
  return <LiveCards.Provider value={model}>
    {actionError && <p className="stack-empty" role="alert">{actionError}</p>}
    <Monitor {...monitor} connection={connection} lookup={lookup ?? monitor.lookup}
      sections={sections}/>
  </LiveCards.Provider>
}
