import { useEffect, useRef, useState } from 'react'
import { FuelLog, type Fuel } from '../game/fuel'
import { isLiveWait, waitQueue } from '../game/orbit'
import type { Preferences } from '../game/preferences'
import { crashed, dayPoints, freshDay, liveMultiplier, localDay, step, type DayLedger } from '../game/score'
import { SatelliteState, type Satellite } from '../game/types'
import { FlightList, isListKey, NEXT_WAIT_KEY, type FlightListHandle } from './FlightList'
import { Hud, Planet, type HudState } from './Hud'
import { LeaderLine, type LeaderHandle } from './LeaderLine'
import { OrbitField, useDocumentVisible } from './OrbitField'
import { SoundToggle } from './SoundToggle'
import { useMissionSound } from './useSound'
import styles from './MissionControl.module.css'

export interface MissionControlProps {
  /** The satellites as the latest cards show them. */
  satellites: Satellite[]
  preferences: Preferences
  /** Keeps changed preferences (saved by the caller, coalesced). */
  onPreferences(preferences: Preferences): void
  /** Opens a satellite's session in Orbit. Rejects with what to say when it cannot. */
  onOpen(satellite: Satellite): Promise<void>
}

/** How often the score and fuel are read while the view shows. */
export const TICK_MS = 1_000

/** Whether a key event came from somewhere typing goes (the goal field, the volume slider). */
const isTextField = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement && (target.isContentEditable || target.matches('input, textarea, select'))

/** Today's ledger at `now`, and the best day with it: a new day's ledger starts at zero, the best carries over. */
function advance(prefs: Preferences, sats: readonly Satellite[], now: number): Preferences {
  const ledger: DayLedger = step(prefs.ledger ?? freshDay(now), sats, now)
  return { ...prefs, ledger, best: Math.max(prefs.best, dayPoints(ledger)) }
}

/**
 * Mission Control: the flight list down the left, the orbit field in the middle with your multiplier on the planet, and
 * the HUD down the right (today's points toward the daily goal, and fuel). While the view shows it scores each second
 * (score.ts's step) and samples each satellite's cost for its burn; hidden, nothing counts. The view's keys (j and k
 * between rows, w to the wait nearest to crashing, Enter to open) work anywhere but a text field.
 */
export function MissionControl({ satellites, preferences, onPreferences, onOpen }: MissionControlProps) {
  const visible = useDocumentVisible()
  const [now, setNow] = useState(() => Date.now())
  const [prefs, setPrefs] = useState(preferences)
  const [fuel, setFuel] = useState<ReadonlyMap<string, Fuel>>(new Map())
  const [error, setError] = useState<string | null>(null)
  const log = useRef(new FuelLog())
  const latest = useRef({ satellites, prefs })
  latest.current = { satellites, prefs }

  // Kept in `latest` at once too, so a tick before the next render builds on this change rather than over it.
  const keep = (next: Preferences) => {
    latest.current.prefs = next
    setPrefs(next)
    onPreferences(next)
  }

  // The tick: each second while the view shows, score the field and sample its cost. Hidden, the clock stops, and the
  // next look after more than WATCH_GAP_MS counts nothing for the gap.
  useEffect(() => {
    if (!visible) return
    const tick = () => {
      const at = Date.now()
      const { satellites: sats, prefs: current } = latest.current
      setNow(at)
      keep(advance(current, sats, at))
      setFuel(new Map(sats.flatMap((s) => (s.cost ? [[s.key, log.current.record(s.key, s.cost, s.state === SatelliteState.Working, at)] as const] : []))))
      log.current.prune(at)
    }
    tick()
    const timer = setInterval(tick, TICK_MS)
    return () => clearInterval(timer)
    // keep reads through latest; the tick restarts only when the view shows again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible])

  const fueled = satellites.map((s) => {
    const f = fuel.get(s.key)
    return f ? { ...s, fuel: f } : s
  })
  const sound = useMissionSound(fueled, prefs.sound)

  const ledger = prefs.ledger && prefs.ledger.day === localDay(now) ? prefs.ledger : null
  const burns = fueled.flatMap((s) => (s.fuel?.usdPerHour != null ? [s.fuel.usdPerHour] : []))
  const live = fueled.filter((s) => isLiveWait(s, now))
  const hud: HudState = {
    points: ledger ? dayPoints(ledger) : 0,
    best: prefs.best,
    goal: prefs.goal,
    saves: ledger?.saves ?? 0,
    multiplier: liveMultiplier(fueled, now),
    working: fueled.filter((s) => s.state === SatelliteState.Working).length,
    crashed: live.some((s) => crashed(now - s.since)),
    burnPerHour: burns.length > 0 ? burns.reduce((a, b) => a + Math.max(0, b), 0) : null,
    runaways: fueled.filter((s) => s.fuel?.runaway).length,
  }

  const open = (s: Satellite) => {
    setError(null)
    onOpen(s).catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
  }

  // The list's leader line: the row under the pointer or with keyboard focus, else the satellite nearest the list.
  const listScroller = useRef<HTMLDivElement>(null)
  const leader = useRef<LeaderHandle>(null)
  const flights = useRef<FlightListHandle>(null)
  const [leaderKey, setLeaderKey] = useState<string | null>(null)
  const [hovered, setHovered] = useState<string | null>(null)
  const [focused, setFocused] = useState<string | null>(null)
  const pointed = [hovered, focused].find((key) => key !== null && fueled.some((s) => s.key === key)) ?? null

  const onKey = useRef<(e: KeyboardEvent) => void>(() => {})
  onKey.current = (e) => {
    if (e.key === NEXT_WAIT_KEY) {
      const head = waitQueue(fueled, Date.now())[0]
      if (!head) return
      flights.current?.focusRow(head.key)
    } else if (isListKey(e.key)) {
      if (!flights.current?.move(e.key, focused)) return
    } else return
    e.preventDefault()
  }
  useEffect(() => {
    const listen = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.defaultPrevented || isTextField(e.target)) return
      onKey.current(e)
    }
    window.addEventListener('keydown', listen)
    return () => window.removeEventListener('keydown', listen)
  }, [])

  return (
    <main className={styles.page}>
      <div className={styles.stage}>
        <div className={styles.flights}>
          <FlightList
            satellites={fueled}
            now={now}
            onOpen={open}
            leaderKey={leaderKey}
            onHover={setHovered}
            onFocus={setFocused}
            scroller={listScroller}
            handle={flights}
            waiting={{ count: live.length, crashed: hud.crashed }}
          />
        </div>
        <Hud
          hud={hud}
          onGoal={(goal) => keep({ ...latest.current.prefs, goal })}
          sound={<SoundToggle sound={prefs.sound} onChange={(s) => keep({ ...latest.current.prefs, sound: s })} onPreview={sound.preview} />}
        />
        <div className={styles.sky}>
          <div className={styles.field}>
            <OrbitField satellites={fueled} onOpen={open} pointedKey={pointed} onFrame={(frame) => leader.current?.frame(frame)} core={<Planet hud={hud} />} />
          </div>
        </div>
        <LeaderLine pointed={pointed} list={listScroller} handle={leader} onLeader={setLeaderKey} />
        {error && (
          <p role="alert" className={`body-sm destructive ${styles.error}`}>
            {error}
          </p>
        )}
      </div>
    </main>
  )
}
