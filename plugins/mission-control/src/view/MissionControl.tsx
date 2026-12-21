import { useEffect, useRef, useState } from 'react'
import { FuelLog, type Fuel } from '../game/fuel'
import { waitQueue } from '../game/orbit'
import type { Preferences } from '../game/preferences'
import { dayAt, dayPoints, fieldStatus, freshDay, localDay, savedBetween, step } from '../game/score'
import { SatelliteState, type Satellite } from '../game/types'
import { FlightList, isListKey, NEXT_WAIT_KEY, type FlightListHandle } from './FlightList'
import { Hud, Planet, type HudState } from './Hud'
import { LeaderLine, type LeaderHandle } from './LeaderLine'
import { useDocumentVisible } from './hooks'
import { OrbitField, type SaveEvent } from './OrbitField'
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
  const ledger = step(prefs.ledger ?? freshDay(now), sats, now)
  return { ...prefs, ledger, best: Math.max(prefs.best, dayPoints(ledger)) }
}

/** Whether two preferences differ in more than the ledger's last look, which alone is not worth a save. */
const worthSaving = (a: Preferences, b: Preferences): boolean =>
  JSON.stringify({ ...a, ledger: a.ledger && { ...a.ledger, last: 0 } }) !== JSON.stringify({ ...b, ledger: b.ledger && { ...b.ledger, last: 0 } })

/** Whether two fuel readings would draw the same. */
const sameFuel = (a: ReadonlyMap<string, Fuel>, b: ReadonlyMap<string, Fuel>): boolean =>
  a.size === b.size && [...b].every(([key, f]) => a.get(key)?.usdPerHour === f.usdPerHour && a.get(key)?.runaway === f.runaway)

/**
 * Mission Control: the flight list down the left, the orbit field in the middle with your multiplier on the planet, and
 * the HUD down the right (today's points toward the daily goal, and fuel). While the view shows it ticks each second:
 * it scores the field (score.ts's step), pops the saves that scored, samples each satellite's cost for its burn and
 * plays the sound. Hidden, nothing counts and nothing sounds. The view's keys (j and k
 * between rows, w to the wait nearest to crashing, Enter to open) work anywhere but a text field.
 */
export function MissionControl({ satellites, preferences, onPreferences, onOpen }: MissionControlProps) {
  const visible = useDocumentVisible()
  const [now, setNow] = useState(() => Date.now())
  const [prefs, setPrefs] = useState(preferences)
  const [fuel, setFuel] = useState<ReadonlyMap<string, Fuel>>(new Map())
  const [saved, setSaved] = useState<SaveEvent | null>(null)
  const [error, setError] = useState<string | null>(null)
  const log = useRef(new FuelLog())
  const sound = useMissionSound(prefs.sound, visible)
  const latest = useRef({ satellites, prefs, sound })
  latest.current = { satellites, prefs, sound }
  // The satellites at the last tick: a save is popped where its waiting satellite was.
  const looked = useRef<readonly Satellite[]>([])

  // Kept in `latest` at once too, so a tick before the next render builds on this change rather than over it.
  const keep = (next: Preferences, save = true) => {
    latest.current.prefs = next
    setPrefs(next)
    if (save) onPreferences(next)
  }

  // The tick: each second while the view shows. Hidden, the clock stops, and the next look after more than WATCH_GAP_MS
  // counts nothing for the gap.
  useEffect(() => {
    if (!visible) return
    const tick = () => {
      const at = Date.now()
      const { satellites: sats, prefs: current, sound: play } = latest.current
      setNow(at)
      const answered = current.ledger ? new Set(savedBetween(dayAt(current.ledger, at), sats, at).map((w) => w.key)) : null
      if (answered?.size) setSaved({ satellites: looked.current.filter((s) => answered.has(s.key)), at })
      looked.current = sats
      const next = advance(current, sats, at)
      keep(next, worthSaving(current, next))
      const fuel = new Map(sats.flatMap((s) => (s.cost ? [[s.key, log.current.record(s.key, s.cost, s.state === SatelliteState.Working, at)] as const] : [])))
      setFuel((prev) => (sameFuel(prev, fuel) ? prev : fuel))
      log.current.prune(at)
      play.update({ satellites: sats, now: at })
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

  const ledger = prefs.ledger && prefs.ledger.day === localDay(now) ? prefs.ledger : null
  const burns = fueled.flatMap((s) => (s.fuel?.usdPerHour != null ? [s.fuel.usdPerHour] : []))
  const field = fieldStatus(fueled, now)
  const hud: HudState = {
    points: ledger ? dayPoints(ledger) : 0,
    best: prefs.best,
    goal: prefs.goal,
    saves: ledger?.saves ?? 0,
    multiplier: field.multiplier,
    working: field.working,
    crashed: field.crashed,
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
            waiting={{ count: field.live.length, crashed: field.crashed }}
          />
        </div>
        <Hud
          hud={hud}
          onGoal={(goal) => keep({ ...latest.current.prefs, goal })}
          sound={<SoundToggle sound={prefs.sound} onChange={(s) => keep({ ...latest.current.prefs, sound: s })} onPreview={sound.preview} />}
        />
        <div className={styles.sky}>
          <div className={styles.field}>
            <OrbitField satellites={fueled} onOpen={open} saved={saved} pointedKey={pointed} onFrame={(frame) => leader.current?.frame(frame)} core={<Planet hud={hud} />} />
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
