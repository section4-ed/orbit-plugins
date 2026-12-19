import { useEffect, useSyncExternalStore, type ReactElement } from 'react'
import { Monitor } from './Monitor'
import type { ProjectsModel } from './state'
import './projects.css'

export function Projects({ model, edit, lookup }: {
  model: ProjectsModel
  edit?: (root: string) => void
  lookup?: ProjectsModel['lookup']
}): ReactElement {
  const { monitor, denied, catalogError, actionError } = useSyncExternalStore(model.subscribe, model.getSnapshot)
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

  if (denied) return <main className="stack-empty" role="alert">Linear access is unavailable.</main>
  return <>
    {catalogError && <p className="stack-empty" role="alert">{catalogError} <button onClick={monitor.refresh}>Retry</button></p>}
    {actionError && <p className="stack-empty" role="alert">{actionError}</p>}
    <Monitor {...monitor} lookup={lookup ?? monitor.lookup}
      sections={edit ? monitor.sections.map(section => ({ ...section, edit })) : monitor.sections}/>
  </>
}
