import { useEffect, useState } from 'react'
import { LinkDialog } from '../view/LinkDialog'
import { Projects } from '../view/Projects'
import type { ProjectsApi } from './reader'
import { createView } from './services'
import '../view/theme.css'

type View = Awaited<ReturnType<typeof createView>>
export function OrbitView({api, kind}: {api:ProjectsApi, kind:'tab'|'action'}) {
  const [view, setView] = useState<View>()
  const [error, setError] = useState('')
  const [editing, edit] = useState<string>()
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    const {signal} = controller
    function fail(message:string) {
      if (signal.aborted) return
      controller.abort()
      setView(undefined)
      edit(undefined)
      setError(message)
    }
    createView(api, kind, signal, fail).then(next => {
      if (signal.aborted) return
      setView(next)
      edit(next.sessionRef)
    }, () => fail('Could not verify Linear access. Check the Codex connection and plugin permissions.'))
    return () => controller.abort()
  }, [api, kind, retry])
  if (error) return <main className="stack-empty" role="alert">{error} <button onClick={() => {
    setError('')
    setRetry(value => value + 1)
  }}>Retry</button></main>
  if (!view) return <main role="status" className="stack-empty">Connecting to Linear…</main>
  function close() {
    if (view?.sessionRef) void view.close()
    else edit(undefined)
  }
  return <>
    {kind === 'tab' && <Projects model={view.model} edit={edit}/>}
    {editing && <LinkDialog root={editing} model={view.model} lookupRevision={0} close={close}/>}
  </>
}
