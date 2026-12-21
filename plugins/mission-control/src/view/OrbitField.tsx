import { CircleDot, CircleX, Flame, Hourglass, LoaderCircle, Moon, TriangleAlert, type LucideIcon } from 'lucide-react'
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { formatTime, plural } from '../game/format'
import {
  CENTRE,
  CORE_RADIUS,
  FIELD_SIZE,
  HIGH_ORBIT,
  LANDING_RADIUS,
  LOW_ORBIT,
  MOON_ORBIT,
  MOON_RADIUS,
  OrbitPhase,
  SATELLITE_RADIUS,
  crashedBetween,
  decayFraction,
  isLiveWait,
  landedAngles,
  moonOverflow,
  moonPlaces,
  orbitAnchor,
  polar,
  quietFor,
  saveLeft,
  satellitePlace,
  savesBetween,
  spinNow,
  timeInState,
  transferLead,
  transferring,
  type SatellitePlace,
  type TransferFrom,
} from '../game/orbit'
import { localDay, SAVE_POINTS, SAVE_WINDOW_MS } from '../game/score'
import { MoonKind, SatelliteState, type Moon as SatelliteMoon, type Satellite } from '../game/types'
import { HostMark, hostColor } from './brands'
import styles from './OrbitField.module.css'

export interface OrbitFieldProps {
  satellites: Satellite[]
  /** A satellite was clicked: its session opens. */
  onOpen(satellite: Satellite): void
  /** What sits on the planet, over the core (HTML, centred). */
  core?: ReactNode
  /** A satellite pointed at from outside the field (the list's hovered or focused row): drawn highlighted. */
  pointedKey?: string | null
  /** Each drawn frame: where every satellite was drawn, and the field's element (FIELD_SIZE units wide). Must stay cheap. */
  onFrame?(frame: FieldFrame): void
}

/** One drawn frame of the field: each satellite's place by key, in field units, and the element they are drawn in. */
export interface FieldFrame {
  places: ReadonlyMap<string, SatellitePlace>
  field: HTMLElement
}

/** How long a save's "+5 save" shows where the wait was answered. */
export const SAVE_POP_MS = 1_500

/** How the field's clock runs: every frame while it animates; every second under reduced motion; not at all while hidden. */
type ClockMode = 'frame' | 'second' | 'off'

/** The longest step one frame may move the animation, so a stalled frame never throws satellites round their rings. */
const MAX_STEP_MS = 100

/**
 * The field's two clocks (orbit.ts): real time, and animation time, which starts at real time and runs only in 'frame'.
 * `from` is the real time this step started from, so a hidden spell never counts as time the field watched.
 */
function useFieldClock(mode: ClockMode): { now: number; t: number; from: number } {
  const [clock, setClock] = useState(() => {
    const at = Date.now()
    return { now: at, t: at, from: at }
  })
  useEffect(() => {
    if (mode === 'off') return
    let last = Date.now()
    const step = () => {
      const at = Date.now()
      const from = last
      last = at
      setClock((c) => ({ now: at, from, t: mode === 'frame' ? c.t + Math.min(MAX_STEP_MS, Math.max(0, at - from)) : c.t }))
    }
    if (mode === 'second') {
      step()
      const timer = setInterval(step, 1000)
      return () => clearInterval(timer)
    }
    let frame = requestAnimationFrame(function tick() {
      step()
      frame = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(frame)
  }, [mode])
  return clock
}

const reducedMotionQuery = () => (typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null)

/** Whether the system asks for reduced motion, following it as it changes. */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => reducedMotionQuery()?.matches ?? false)
  useEffect(() => {
    const media = reducedMotionQuery()
    if (!media) return
    const update = () => setReduced(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  return reduced
}

/** Whether the view is showing (Orbit's window not hidden, and this tab the one in front). */
export function useDocumentVisible(): boolean {
  const [visible, setVisible] = useState(() => document.visibilityState !== 'hidden')
  useEffect(() => {
    const update = () => setVisible(document.visibilityState !== 'hidden')
    document.addEventListener('visibilitychange', update)
    return () => document.removeEventListener('visibilitychange', update)
  }, [])
  return visible
}

/** Each phase's shape, after Orbit's board: the shape carries the state, the hue backs it up. */
export const PHASE_ICON: Record<OrbitPhase, LucideIcon> = {
  working: LoaderCircle,
  decaying: TriangleAlert,
  crashing: Flame,
  crashed: Flame,
  dormant: Moon,
  landed: CircleDot,
  struggling: CircleX,
}

/** When a dormant wait began, as a person says it: "9:05 AM" today, "yesterday at 4:12 PM", else "Dec 10 at 4:12 PM". */
function sinceWords(since: number, now: number): string {
  const time = formatTime(since)
  const day = localDay(since)
  if (day === localDay(now)) return time
  if (day === localDay(now - 86_400_000)) return `yesterday at ${time}`
  return `${new Date(since).toLocaleDateString([], { month: 'short', day: 'numeric' })} at ${time}`
}

/** How long a window has left, short: "40s" under a minute, else whole minutes up ("3m"). */
const leftWords = (ms: number): string => (ms < 60_000 ? `${Math.ceil(ms / 1000)}s` : `${Math.ceil(ms / 60_000)}m`)

/** A satellite's state in words, as its button and its row say it. */
export function phaseWords(s: Satellite, phase: OrbitPhase, now: number): string {
  if (phase === OrbitPhase.Landed) return 'Landed, new output'
  if (phase === OrbitPhase.Struggling) return 'Struggling'
  if (phase === OrbitPhase.Working) {
    const working = s.background ? 'Working in background' : 'Working'
    const quiet = quietFor(s, now)
    return quiet > 0 ? `${working}, quiet for ${leftWords(quiet)}` : working
  }
  if (phase === OrbitPhase.Dormant) return `Dormant: waiting since ${sinceWords(s.since, now)}`
  const ask = s.reason ? `Needs you: ${s.reason}` : 'Needs you'
  if (phase === OrbitPhase.Decaying) return saveLeft(s, now) > 0 ? `${ask}, answer now for a save` : ask
  return `Crashed. ${ask}`
}

/**
 * A satellite's moons in words: how many side sessions and subagents it has, and which side sessions wait on you
 * ("2 side sessions, 1 waiting on you: Fix the flaky test · 3 subagents"). Empty with no moons.
 */
export function moonWords(moons: readonly SatelliteMoon[]): string {
  const sides = moons.filter((m) => m.kind === MoonKind.Side)
  const waiting = sides.filter((m) => m.state === SatelliteState.NeedsYou)
  const subagents = moons.filter((m) => m.kind === MoonKind.Subagent).length
  return [
    sides.length > 0 ? `${plural(sides.length, 'side session', 'side sessions')}${waiting.length > 0 ? `, ${waiting.length} waiting on you: ${waiting.map((m) => m.title).join(', ')}` : ''}` : '',
    subagents > 0 ? plural(subagents, 'subagent', 'subagents') : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

/** A length in field units as hundredths of the field's width (CSS multiplies by 1cqw), to place HTML over its drawing. */
const pct = (units: number) => (units / FIELD_SIZE) * 100

/** A satellite's place as its style: its centre and its size, both relative to the field. */
const placeStyle = ({ x, y }: { x: number; y: number }): CSSProperties => ({ '--x': pct(x), '--y': pct(y), '--size': pct(SATELLITE_RADIUS * 2) }) as CSSProperties

/** Where a band's label sits: just outside its ring, up and to the right of the core. */
const bandLabel = (radius: number) => polar(radius + 6, -Math.PI / 4)

/** The health bands, drawn once and never moving, and the landing ring above them. */
const RINGS = (
  <>
    <circle className={styles.band} cx={CENTRE} cy={CENTRE} r={(HIGH_ORBIT + LOW_ORBIT) / 2} strokeWidth={HIGH_ORBIT - LOW_ORBIT} />
    <circle className={styles.ring} data-band="high" cx={CENTRE} cy={CENTRE} r={HIGH_ORBIT} />
    <circle className={styles.ring} data-band="low" cx={CENTRE} cy={CENTRE} r={LOW_ORBIT} />
    <text className={styles.bandLabel} {...bandLabel(HIGH_ORBIT)}>
      healthy
    </text>
    <text className={styles.bandLabel} data-band="low" {...bandLabel(LOW_ORBIT)}>
      struggling
    </text>
    <circle className={styles.landing} cx={CENTRE} cy={CENTRE} r={LANDING_RADIUS} />
  </>
)

/** How far round its ring a moving satellite's trail reaches behind it, and a turning moon's round its satellite, in radians. */
const SATELLITE_TRAIL = 0.45
const MOON_TRAIL = 0.7

/** A trail: an arc on the circle of `radius` round `centre` (the field's, unless given), from `span` behind `angle` to it. */
function arcBehind(radius: number, angle: number, span: number, centre?: { x: number; y: number }): string {
  const from = polar(radius, angle - span, centre)
  const to = polar(radius, angle, centre)
  return `M ${from.x} ${from.y} A ${radius} ${radius} 0 0 1 ${to.x} ${to.y}`
}

/** A waiting satellite's identity for its spiral: the same session waiting again starts a new one. */
const waitKey = (s: Satellite) => `${s.key}@${s.since}`

/** A save's "+5 save": the wait it was, where it was last drawn, and when it ended. */
interface SavePop {
  wait: string
  place: SatellitePlace
  at: number
}

/**
 * Every session in flight, as a satellite round you. Working ones circle the healthy band, sinking as they go quiet; one
 * waiting on you turns the warning colour and spirals in over ten minutes from when it asked, then crashes into the core;
 * a wait left long enough goes dormant: back on its ring, still and faded. For its first two minutes a wait wears an arc
 * that runs down as its save window closes, and answering it in that time pops "+5 save" where it was. Landed ones wait
 * on the dashed outer ring. Clicking a satellite opens its session (a waiting one at the session that asks). The field
 * stops while the view is hidden, and stands still under reduced motion (decay, crashes and saves still show).
 */
export function OrbitField({ satellites, onOpen, core, pointedKey = null, onFrame }: OrbitFieldProps) {
  const reduced = useReducedMotion()
  const visible = useDocumentVisible()
  const [pops, setPops] = useState<readonly SavePop[]>([])
  const [said, setSaid] = useState('')
  const motion = !reduced && visible
  const { now, t, from } = useFieldClock(!visible ? 'off' : reduced ? 'second' : 'frame')
  const places = useRef(new Map<string, SatellitePlace>())

  // Saves: a new snapshot in which a wait has ended inside its save window, while the field shows, pops where it was.
  const [seen, setSeen] = useState(satellites)
  if (seen !== satellites) {
    setSeen(satellites)
    const at = Date.now()
    const saved = visible ? savesBetween(seen, satellites, at).filter((s) => places.current.has(s.key)) : []
    if (saved.length > 0) {
      const fresh = saved.map((s) => ({ wait: waitKey(s), place: places.current.get(s.key)!, at }))
      setPops((prev) => [...prev.filter((p) => at - p.at < SAVE_POP_MS), ...fresh])
      setSaid(saved.map((s) => `Saved ${s.title}, +${SAVE_POINTS}`).join('. '))
    }
  }

  // Crashes while the field shows, each said once.
  const checked = useRef(now)
  useEffect(() => {
    const crashed = crashedBetween(satellites, Math.max(checked.current, from), now)
    checked.current = now
    if (crashed.length > 0) setSaid(crashed.map((s) => `${s.title} crashed`).join('. '))
  }, [now, from, satellites])

  // When each waiting satellite started waiting on the animation clock, fixed the first time the field sees it wait, so it
  // leaves its ring where it was circling however far pauses have put animation time behind (orbit.ts's waitStart).
  const waitStarts = useRef(new Map<string, number>())
  waitStarts.current = new Map(
    satellites.filter((s) => s.state === SatelliteState.NeedsYou).map((s) => [waitKey(s), waitStarts.current.get(waitKey(s)) ?? s.since - (now - t)]),
  )

  const fieldEl = useRef<HTMLDivElement>(null)
  // A satellite whose phase changes carries on from where it was: its new orbit (anchors) or landing slot (wanted) is set
  // just ahead of it, and it moves there over TRANSFER_MS rather than jumping. Only the move waits on motion.
  const anchors = useRef(new Map<string, number>())
  const wanted = useRef(new Map<string, number>())
  const transfers = useRef(new Map<string, TransferFrom>())
  if (!motion) transfers.current.clear()
  for (const s of satellites) {
    const last = places.current.get(s.key)
    if (s.state === SatelliteState.Landed && last && last.phase !== OrbitPhase.Landed) {
      wanted.current.set(s.key, last.angle + transferLead(spinNow(s.key, last, transfers.current, t), { phase: OrbitPhase.Landed, radius: LANDING_RADIUS }))
    }
  }
  const landed = landedAngles(satellites, wanted.current)
  const shown = satellites.map((s) => {
    const clock = { now, t, landed, waitStart: waitStarts.current.get(waitKey(s)) }
    let clocked = satellitePlace(s, { ...clock, anchor: anchors.current.get(s.key) })
    const last = places.current.get(s.key)
    if (last && last.phase !== clocked.phase && clocked.phase !== OrbitPhase.Landed) {
      const others = [...places.current].flatMap(([key, p]) => (key === s.key ? [] : [p]))
      const anchor = orbitAnchor(last, clocked, anchors.current.get(s.key) ?? 0, spinNow(s.key, last, transfers.current, t), others)
      anchors.current.set(s.key, anchor)
      clocked = satellitePlace(s, { ...clock, anchor })
    }
    return { s, ...transferring(s.key, clocked, motion ? last : undefined, transfers.current, t) }
  })
  const keys = new Set(satellites.map((s) => s.key))
  for (const map of [transfers.current, anchors.current]) for (const key of map.keys()) if (!keys.has(key)) map.delete(key)
  for (const key of wanted.current.keys()) if (!satellites.some((s) => s.key === key && s.state === SatelliteState.Landed)) wanted.current.delete(key)
  places.current = new Map(shown.map(({ s, place }) => [s.key, place]))
  const frame = places.current
  useLayoutEffect(() => {
    if (fieldEl.current) onFrame?.({ places: frame, field: fieldEl.current })
  })

  const popping = pops.filter((p) => now - p.at < SAVE_POP_MS)
  const crashing = shown.filter(({ place }) => place.phase === OrbitPhase.Crashing)
  const live = satellites.filter((s) => isLiveWait(s, now))
  // How near the nearest live wait is to crashing: the core's warning glow.
  const pull = Math.max(0, ...live.map((s) => decayFraction(timeInState(s, now))))

  return (
    <section className={styles.panel} aria-label="Orbit">
      <div ref={fieldEl} className={styles.field} data-motion={motion ? 'on' : 'off'} style={{ '--pop-ms': `${SAVE_POP_MS}ms` } as CSSProperties}>
        <svg className={styles.sky} viewBox={`0 0 ${FIELD_SIZE} ${FIELD_SIZE}`} aria-hidden focusable={false}>
          {RINGS}
          {motion &&
            shown
              .filter(({ place, transfer }) => transfer === null && (place.phase === OrbitPhase.Working || place.phase === OrbitPhase.Decaying))
              .map(({ s, place }) => <path key={s.key} className={styles.trail} data-phase={place.phase} d={arcBehind(place.radius, place.angle, SATELLITE_TRAIL)} />)}
          {shown
            .filter(({ wake }) => wake.length > 0)
            .map(({ s, place, wake }) => (
              <polyline key={`wake:${s.key}`} className={styles.trail} data-phase={place.phase} data-wake points={wake.map((p) => `${p.x},${p.y}`).join(' ')} />
            ))}
          {shown.map(({ s, place }) => {
            const left = place.phase === OrbitPhase.Decaying ? saveLeft(s, now) : 0
            return left > 0 ? (
              <circle
                key={`save:${s.key}`}
                className={styles.saveArc}
                cx={place.x}
                cy={place.y}
                r={SATELLITE_RADIUS + 5}
                pathLength={1}
                strokeDasharray={`${left / SAVE_WINDOW_MS} 1`}
                transform={`rotate(-90 ${place.x} ${place.y})`}
              />
            ) : null
          })}
          {shown.map(({ s, place }) => {
            if (s.moons.length === 0 || place.phase === OrbitPhase.Crashed) return null
            const turning = motion && place.phase === OrbitPhase.Working
            const at = moonPlaces(s.key, place, s.moons.length, t, turning)
            const more = moonOverflow(s.moons.length)
            return (
              <g key={`moons:${s.key}`} className={styles.moons} data-phase={place.phase}>
                {at.map((m, i) => {
                  const moon = s.moons[i]!
                  return (
                    <Fragment key={moon.key}>
                      {turning && <path className={styles.moonTrail} data-state={moon.state} d={arcBehind(MOON_ORBIT, m.angle, MOON_TRAIL, place)} />}
                      <circle className={styles.moon} data-state={moon.state} cx={m.x} cy={m.y} r={MOON_RADIUS} />
                    </Fragment>
                  )
                })}
                {more > 0 && (
                  <text className={styles.moonMore} x={place.x + MOON_ORBIT + 3} y={place.y - MOON_ORBIT}>
                    {`+${more}`}
                  </text>
                )}
              </g>
            )
          })}
          <g className={crashing.length > 0 ? styles.coreHit : undefined}>
            <circle className={styles.halo} cx={CENTRE} cy={CENTRE} r={CORE_RADIUS + 14} style={{ '--pull': pull } as CSSProperties} />
            <circle className={styles.core} cx={CENTRE} cy={CENTRE} r={CORE_RADIUS} />
            {core === undefined && (
              <text className={styles.coreLabel} x={CENTRE} y={CENTRE}>
                You
              </text>
            )}
          </g>
          {motion && crashing.map(({ s }) => <circle key={`crash:${s.key}`} className={styles.pulse} data-kind="crash" cx={CENTRE} cy={CENTRE} r={CORE_RADIUS} />)}
        </svg>
        {motion && crashing.map(({ s, place }) => <span key={`burst:${s.key}`} className={styles.burst} style={placeStyle(place)} aria-hidden />)}
        {shown.map(({ s, place, transfer, burn }) => {
          const left = place.phase === OrbitPhase.Decaying ? saveLeft(s, now) : 0
          const Icon = place.phase === OrbitPhase.Working && s.background ? Hourglass : PHASE_ICON[place.phase]
          const runaway = place.phase === OrbitPhase.Working && s.fuel?.runaway === true
          return (
            <button
              key={s.key}
              type="button"
              className={styles.satellite}
              style={placeStyle(place)}
              data-phase={place.phase}
              data-transfer={transfer ?? undefined}
              data-burn={burn || undefined}
              data-background={s.background || undefined}
              data-runaway={runaway || undefined}
              data-saveable={left > 0 || undefined}
              data-pointed={s.key === pointedKey || undefined}
              aria-label={`${s.title}, ${phaseWords(s, place.phase, now)}`}
              onClick={() => onOpen(s)}
            >
              <Icon aria-hidden />
              <span className={styles.badge} style={{ color: hostColor(s.provider) }} aria-hidden>
                <HostMark provider={s.provider} />
              </span>
            </button>
          )
        })}
        {core !== undefined && <div className={styles.planet}>{core}</div>}
        {popping.map((p) => (
          <span key={`save:${p.wait}:${p.at}`} className={styles.savePop} style={placeStyle(p.place)} aria-hidden>
            {`+${SAVE_POINTS} save`}
          </span>
        ))}
      </div>
      {satellites.length === 0 && <p className={`body-sm ${styles.empty}`}>Nothing in the air.</p>}
      <span className="visually-hidden" aria-live="polite">
        {said}
      </span>
    </section>
  )
}
