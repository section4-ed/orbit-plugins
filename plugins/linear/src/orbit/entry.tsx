import { useEffect, useState } from 'react'
import { LinkDialog } from '../view/LinkDialog'
import { Projects } from '../view/Projects'
import type { ProjectsApi } from './reader'
import { createView } from './services'
import '../view/theme.css'

type View = Awaited<ReturnType<typeof createView>>
type Failure = { message: string, reason: 'connection' | 'revoked' | 'action' }
export function OrbitView({api, kind}: {api:ProjectsApi, kind:'tab'|'action'}) {
  const [view, setView] = useState<View>()
  const [error, setError] = useState<Failure>()
  const [editing, edit] = useState<string>()
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    const {signal} = controller
    function fail(message:string, reason: Failure['reason'] = 'action') {
      if (signal.aborted) return
      controller.abort()
      setView(undefined)
      edit(undefined)
      setError({message, reason})
    }
    createView(api, kind, signal, fail).then(next => {
      if (signal.aborted) return
      setView(next)
      edit(next.sessionRef)
    }, reason => fail('Orbit couldn’t verify Linear access.',
      /denied|revoked|accountChanged/i.test(String(reason)) ? 'revoked' : 'connection'))
    return () => controller.abort()
  }, [api, kind, retry])
  if (error) return <main className="stack-empty">
    <p role="alert">{error.message}</p>
    {error.reason !== 'action' && <details className="connection-help">
      <summary>Connect Linear</summary>
      <ol>
        <li>Sign in to Codex with your ChatGPT account.</li>
        <li>In ChatGPT, open Settings → Plugins → Linear. Choose Connect and authorize the workspace you want to use.</li>
        <li>In Orbit, check access for Linear for Orbit in Settings → Plugins.</li>
      </ol>
    </details>}
    {error.reason === 'revoked'
      ? <p>After connecting, {kind === 'tab' ? 'switch to Home and reopen the Linear tab.' : 'go to Home and reopen Link to Linear.'}</p>
      : <button onClick={() => {
          setError(undefined)
          setRetry(value => value + 1)
        }}>Retry</button>}
  </main>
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
