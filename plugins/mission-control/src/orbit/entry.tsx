import { useEffect, useState } from 'react'
import type { Connection, ProjectsApi } from '../../sdk/orbit-projects-v0.0.2'
import { satellitesOf } from '../game/model'
import { orbitPhase } from '../game/orbit'
import { parsePreferences, type Preferences } from '../game/preferences'
import type { Satellite } from '../game/types'
import { stateLine } from '../view/FlightList'
import { MissionControl } from '../view/MissionControl'
import { moonWords } from '../view/OrbitField'
import { watchCards } from './cards'
import { createRecords, type Records } from './records'
import '../view/tokens.css'
import './entry.css'

type Failure = { message: string; reason: 'connection' | 'revoked' }

interface Session {
  api: ProjectsApi
  records: Records
  preferences: Preferences
  sessionRef: string | undefined
}

/**
 * How to give Orbit the connector it asks for. Mission Control never reads Linear: plugin API 0.0.2 hands session cards
 * only to a view that also holds a connector, so this one asks for Linear until Orbit lets a view read cards alone.
 */
function ConnectionHelp() {
  return (
    <details className="connection-help">
      <summary>Why Linear?</summary>
      <p>
        Orbit only shares session cards with a plugin that also has a connector, so Mission Control asks for Linear. It never reads anything from
        Linear.
      </p>
      <dl>
        <dt>Claude Code</dt>
        <dd>In Claude.ai, open Settings → Connectors and connect Linear. Sign in to Claude Code with the same account.</dd>
        <dt>Codex</dt>
        <dd>Sign in to Codex with your ChatGPT account. In ChatGPT, open Settings → Plugins → Linear, choose Connect and authorize your workspace.</dd>
        <dt>Orbit</dt>
        <dd>Check access for Mission Control in Settings → Plugins.</dd>
      </dl>
    </details>
  )
}

/** Opens `s`'s session in Orbit, saving first so nothing waits on a hidden view. */
async function openSession(session: Session, s: Satellite): Promise<void> {
  await session.records.flush()
  try {
    await session.api.call('open', { ref: s.ref })
  } catch {
    throw new Error(`Couldn’t open ${s.title}.`)
  }
}

export function OrbitView({ api, kind }: { api: ProjectsApi; kind: 'tab' | 'action' }) {
  const [session, setSession] = useState<Session>()
  const [snapshot, setSnapshot] = useState<unknown>()
  const [error, setError] = useState<Failure>()
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    let stopped = false
    let dispose = () => {}
    const fail = (message: string, reason: Failure['reason']) => {
      if (stopped) return
      stopped = true
      dispose()
      setSession(undefined)
      setError({ message, reason })
    }
    const revoke = () => fail('Orbit ended Mission Control’s access.', 'revoked')
    api.call('connect').then(
      (answer) => {
        if (stopped) return
        const connection = answer as Connection
        if (!connection?.identity || typeof connection.revision !== 'number' || (kind === 'action' && !connection.sessionRef)) {
          fail('Orbit couldn’t verify the connection.', 'revoked')
          return
        }
        const records = createRecords(api, connection, () => fail('Mission Control couldn’t save today’s points. Reopen the tab to carry on.', 'connection'))
        const stopCards = watchCards(api, connection.identity, connection.sessions?.revision ?? -1, setSnapshot, revoke)
        const flush = () => void records.flush()
        const onHide = () => document.hidden && flush()
        document.addEventListener('visibilitychange', onHide)
        window.addEventListener('pagehide', flush)
        dispose = () => {
          stopCards()
          void records.flush().finally(records.dispose)
          document.removeEventListener('visibilitychange', onHide)
          window.removeEventListener('pagehide', flush)
        }
        setSnapshot(connection.sessions)
        setSession({ api, records, preferences: parsePreferences(connection.preferences), sessionRef: connection.sessionRef })
      },
      (e: unknown) => {
        const reason = String(e)
        if (/\b(?:denied|revoked|accountChanged)\b/i.test(reason)) fail('Orbit couldn’t verify Mission Control’s access.', 'revoked')
        else if (/\bcancelled\b/i.test(reason)) fail('Connection selection was cancelled.', 'connection')
        else if (/\bunavailable\b/i.test(reason)) fail('Orbit couldn’t find an available Linear connection.', 'connection')
        else fail('Orbit couldn’t connect Mission Control.', 'connection')
      },
    )
    return () => {
      stopped = true
      dispose()
    }
  }, [api, kind, retry])

  if (error)
    return (
      <main className="notice">
        <p role="alert">{error.message}</p>
        <ConnectionHelp />
        {error.reason === 'revoked' ? (
          <p>After connecting, switch to Home and reopen Mission Control.</p>
        ) : (
          <button
            type="button"
            className="notice-button"
            onClick={() => {
              setError(undefined)
              setRetry((n) => n + 1)
            }}
          >
            Retry
          </button>
        )}
      </main>
    )
  if (!session)
    return (
      <main role="status" className="notice">
        Connecting…
      </main>
    )
  const satellites = satellitesOf(snapshot, Date.now())?.satellites ?? []
  if (kind === 'action') return <ActionView session={session} satellites={satellites} />
  return (
    <MissionControl
      satellites={satellites}
      preferences={session.preferences}
      onPreferences={(p) => session.records.write(p)}
      onOpen={(s) => openSession(session, s)}
    />
  )
}

/** Home's Show in Mission Control: the session as Mission Control sees it, with Open and Close. */
function ActionView({ session, satellites }: { session: Session; satellites: Satellite[] }) {
  const s = satellites.find((o) => o.key === session.sessionRef)
  const [error, setError] = useState<string | null>(null)
  const close = () => void session.api.call('close').catch(() => setError('Couldn’t return to Home.'))
  const now = Date.now()
  return (
    <main className="notice action">
      {s ? (
        <>
          <h1 className="title-sm">{s.title}</h1>
          <p className="body-sm secondary">{stateLine(s, orbitPhase(s, now), now)}</p>
          {s.moons.length > 0 && <p className="body-sm secondary">{moonWords(s.moons)}</p>}
          {s.step && <p className="body-xs tertiary">{s.step}</p>}
        </>
      ) : (
        <p className="body-sm">This session isn’t in flight: it is not working, waiting on you or holding new output.</p>
      )}
      {error && (
        <p role="alert" className="body-sm destructive">
          {error}
        </p>
      )}
      <div className="notice-actions">
        {s && (
          <button type="button" className="notice-button" onClick={() => openSession(session, s).catch((e: Error) => setError(e.message))}>
            Open session
          </button>
        )}
        <button type="button" className="notice-button" onClick={close}>
          Close
        </button>
      </div>
    </main>
  )
}
