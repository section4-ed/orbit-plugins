import { useState } from 'react'
import { orbitPhase } from '../game/orbit'
import type { Satellite } from '../game/types'
import { moonWords } from './describe'
import { stateLine } from './FlightList'

export interface ActionViewProps {
  /** The card's session as Mission Control sees it, or undefined when it is not in flight. */
  satellite: Satellite | undefined
  /** Opens its session in Orbit. Rejects with what to say when it cannot. */
  onOpen(satellite: Satellite): Promise<void>
  /** Returns to Home. */
  onClose(): Promise<void>
}

/** Home's Show in Mission Control: the session as Mission Control sees it, with Open and Close. */
export function ActionView({ satellite: s, onOpen, onClose }: ActionViewProps) {
  const [error, setError] = useState<string | null>(null)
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
          <button type="button" className="notice-button" onClick={() => onOpen(s).catch((e: Error) => setError(e.message))}>
            Open session
          </button>
        )}
        <button type="button" className="notice-button" onClick={() => onClose().catch(() => setError('Couldn’t return to Home.'))}>
          Close
        </button>
      </div>
    </main>
  )
}
