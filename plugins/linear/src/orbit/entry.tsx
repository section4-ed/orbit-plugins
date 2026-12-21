import { useEffect, useState } from 'react'
import { LinearReadError } from '../data/reader'
import { LinkDialog } from '../view/LinkDialog'
import { Projects } from '../view/Projects'
import type { ProjectsApi } from './reader'
import { createView } from './services'
import '../view/theme.css'

type View = Awaited<ReturnType<typeof createView>>
type Failure = { message: string, reason: 'connection' | 'revoked' | 'action' }

function ConnectionHelp() {
  return <details className="connection-help">
    <summary>Connect Linear</summary>
    <dl>
      <dt>Claude Code</dt>
      <dd>In Claude.ai, open Settings → Connectors and connect Linear. Sign in to Claude Code with the same account.</dd>
      <dt>Codex</dt>
      <dd>Sign in to Codex with your ChatGPT account. In ChatGPT, open Settings → Plugins → Linear, choose Connect and authorize your workspace.</dd>
      <dt>Orbit</dt>
      <dd>Check access for Linear for Orbit in Settings → Plugins.</dd>
    </dl>
  </details>
}

export function OrbitView({api, kind}: {api:ProjectsApi, kind:'tab'|'action'}) {
  const [view, setView] = useState<View>()
  const [error, setError] = useState<Failure>()
  const [editing, edit] = useState<string>()
  const [retry, setRetry] = useState(0)
  const [replacing, setReplacing] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    const {signal} = controller
    function clearView() {
      controller.abort()
      setView(undefined)
      edit(undefined)
    }
    function fail(message:string, reason: Failure['reason'] = 'action') {
      if (signal.aborted) return
      clearView()
      setError({message, reason})
    }
    createView(api, kind, signal, fail, () => {
      clearView()
      setReplacing(true)
    }).then(next => {
      if (signal.aborted) return
      setView(next)
      edit(next.sessionRef)
    }, error => {
      const reason = String(error)
      if ((error instanceof LinearReadError && error.kind === 'denied')
        || /\b(?:denied|revoked|accountChanged)\b/i.test(reason)) {
        fail('Orbit couldn’t verify Linear access.', 'revoked')
      } else if (/\bcancelled\b/i.test(reason)) {
        fail('Linear connection selection was cancelled.', 'connection')
      } else if (/\bunavailable\b/i.test(reason)) {
        fail('Orbit couldn’t find an available Linear connection.', 'connection')
      } else {
        fail('Orbit couldn’t connect to Linear.', 'connection')
      }
    })
    return () => controller.abort()
  }, [api, kind, retry])
  if (error) return <main className="stack-empty">
    <p role="alert">{error.message}</p>
    {error.reason !== 'action' && <ConnectionHelp/>}
    {error.reason === 'revoked'
      ? <p>After connecting, {kind === 'tab' ? 'switch to Home and reopen the Linear tab.' : 'go to Home and reopen Link to Linear.'}</p>
      : <button type="button" onClick={() => {
          setError(undefined)
          setRetry(value => value + 1)
        }}>Retry</button>}
  </main>
  if (!view) return <main role="status" className="stack-empty">
    {replacing ? 'Opening the new Linear connection…' : 'Connecting to Linear…'}
  </main>
  function close() {
    if (view?.sessionRef) void view.close()
    else edit(undefined)
  }
  return <>
    {kind === 'tab' && <Projects model={view.model} edit={edit}
      connection={{provider:view.provider, change:view.changeConnection}}/>}
    {editing && <LinkDialog root={editing} model={view.model} lookupRevision={0} close={close}/>}
  </>
}
