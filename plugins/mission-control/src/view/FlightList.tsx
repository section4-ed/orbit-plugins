import { useImperativeHandle, useLayoutEffect, useRef, type Ref, type RefObject } from 'react'
import { formatUsd } from '../game/format'
import { crashAt, health, OrbitPhase, orbitPhase } from '../game/orbit'
import type { Satellite } from '../game/types'
import { HostMark, hostColor } from './brands'
import { LEADER_ROW, leaderRow, leaderRows, ROW_SLIDE } from './LeaderLine'
import { moonWords, PHASE_ICON, phaseWords } from './OrbitField'
import styles from './FlightList.module.css'

export interface FlightListProps {
  satellites: Satellite[]
  /** The time the snapshot is drawn against. */
  now: number
  /** Opens a satellite's session. */
  onOpen(satellite: Satellite): void
  /** The satellite the leader line is drawn to: its row is marked as where the line starts. */
  leaderKey?: string | null
  /** The pointer came onto a row (its satellite's key) or left the rows (null): its leader line shows. */
  onHover?(key: string | null): void
  /** Keyboard focus came into a row or left it (null): its leader line shows, as for the pointer. */
  onFocus?(key: string | null): void
  /** The rows' scrolling box, which the leader line measures its rows in (LEADER_ROW). */
  scroller?: Ref<HTMLDivElement>
  /** Live waits (dormant ones left out), and whether one has crashed: the head counts them, red once one has crashed. */
  waiting: { count: number; crashed: boolean }
  /** Takes the list's keys (FlightListHandle). */
  handle?: Ref<FlightListHandle>
}

/** How long a row takes to slide to its new place when the list reorders. */
export const REORDER_MS = 220

/** The list's own keys: j and k move between rows. */
export enum ListKey {
  Down = 'j',
  Up = 'k',
}

const LIST_KEY_SET: ReadonlySet<string> = new Set(Object.values(ListKey))

/** Whether `key` (a KeyboardEvent's) is one of the list's own. */
export const isListKey = (key: string): key is ListKey => LIST_KEY_SET.has(key)

/** The key that moves focus to the wait nearest to crashing. */
export const NEXT_WAIT_KEY = 'w'

/** The keys the list's foot names. */
const KEY_HINT: readonly { label: string; does: string }[] = [
  { label: `${ListKey.Down} ${ListKey.Up}`.toUpperCase(), does: 'move' },
  { label: 'Enter', does: 'open' },
  { label: NEXT_WAIT_KEY.toUpperCase(), does: 'next wait' },
]

/** What the view drives the list through. */
export interface FlightListHandle {
  /** Moves focus to the next or previous row from the row `at` (from none, the first or last). Whether it did. */
  move(key: ListKey, at: string | null): boolean
  /** Moves keyboard focus to satellite `key`'s row. */
  focusRow(key: string): void
}

/** Where each phase sits in the list: what needs you soonest first. */
const PHASE_ORDER: Record<OrbitPhase, number> = { crashed: 0, crashing: 0, decaying: 1, struggling: 2, landed: 3, working: 4, dormant: 5 }

/**
 * The satellites in the list's order: crashed waits, then live ones nearest crashing first, landed oldest first, working
 * least healthy first, dormant waits last.
 */
export function flightOrder(sats: readonly Satellite[], now: number): Satellite[] {
  const tieBreak = (a: Satellite, b: Satellite, phase: OrbitPhase): number => {
    if (phase === OrbitPhase.Decaying) return crashAt(a) - crashAt(b)
    if (phase === OrbitPhase.Working) return health(a, now) - health(b, now)
    return a.since - b.since
  }
  return [...sats].sort((a, b) => {
    const pa = orbitPhase(a, now)
    const diff = PHASE_ORDER[pa] - PHASE_ORDER[orbitPhase(b, now)]
    return diff !== 0 ? diff : tieBreak(a, b, pa) || a.key.localeCompare(b.key)
  })
}

/** Minutes left, short: "under a minute", "4 min". */
const minutesWords = (ms: number): string => (ms < 60_000 ? 'under a minute' : `${Math.ceil(ms / 60_000)} min`)

/** A row's state line: its phase in words, with when a falling wait crashes. */
export function stateLine(s: Satellite, phase: OrbitPhase, now: number): string {
  const words = phaseWords(s, phase, now)
  return phase === OrbitPhase.Decaying ? `${words} · crashes in ${minutesWords(crashAt(s) - now)}` : words
}

/** The attribute on a row's title button: the list's keys move focus between them. */
const ROW_TITLE = 'data-row-title'

/**
 * Every satellite on the field as a list down the left of Mission Control, most urgent first. A row under the pointer or
 * keyboard focus draws its leader line to its satellite (LeaderLine, through onHover and onFocus); its title opens its
 * session. When the order changes the rows slide to their new places (unless motion is reduced), and a pointer held still
 * over the list hovers the row now under it. A line at its foot names the keys.
 */
export function FlightList({ satellites, now, onOpen, leaderKey = null, onHover, onFocus, scroller, handle, waiting }: FlightListProps) {
  const rows = flightOrder(satellites, now)
  const list = useRef<HTMLUListElement>(null)
  const pointer = useReorder(list, rows.map((s) => s.key).join('\n'), onHover)
  const focusTitle = (row: HTMLElement | null | undefined) => row?.querySelector<HTMLElement>(`[${ROW_TITLE}]`)?.focus()
  useImperativeHandle(handle, () => ({
    move(key, at) {
      if (rows.length === 0) return false
      const i = rows.findIndex((s) => s.key === at)
      const step = key === ListKey.Down ? 1 : -1
      const to = i < 0 ? (step > 0 ? 0 : rows.length - 1) : Math.min(rows.length - 1, Math.max(0, i + step))
      focusTitle(leaderRow(list.current, rows[to]!.key))
      return true
    },
    focusRow: (key) => focusTitle(leaderRow(list.current, key)),
  }))
  return (
    <section className={styles.panel} aria-label="In flight">
      <div className={styles.head}>
        <h2 className="title-sm">In flight</h2>
        <span className="body-sm secondary">{rows.length}</span>
        {waiting.count > 0 && <span className={`body-sm ${waiting.crashed ? 'destructive' : 'warning'}`}>{`· ${waiting.count} waiting`}</span>}
      </div>
      <div ref={scroller} className={styles.scroller}>
        {rows.length === 0 ? (
          <p className="body-sm">Nothing in the air.</p>
        ) : (
          <ul
            ref={list}
            className={styles.rows}
            onMouseMove={(e) => (pointer.current = e.clientY)}
            onMouseLeave={() => {
              pointer.current = null
              onHover?.(null)
            }}
          >
            {rows.map((s) => (
              <FlightRow key={s.key} satellite={s} now={now} leader={s.key === leaderKey} onOpen={onOpen} onHover={onHover} onFocus={onFocus} />
            ))}
          </ul>
        )}
      </div>
      <p className={`body-xs tertiary ${styles.keys}`} aria-label="Keys">
        {KEY_HINT.map(({ label, does }) => (
          <span key={label}>
            <kbd className={styles.key}>{label}</kbd> {does}
          </span>
        ))}
      </p>
    </section>
  )
}

/** Each row's top, by its satellite's key, as the list is laid out now. */
function rowTops(list: HTMLElement | null): Map<string, number> {
  return new Map(leaderRows(list).map((row) => [row.getAttribute(LEADER_ROW)!, row.getBoundingClientRect().top]))
}

const reducedMotion = (): boolean => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

/**
 * The list's reorders (`order`, its keys in order): each row slides from where it was to where it now is (FLIP), unless
 * motion is reduced; and a pointer held still over the list hovers the row now under it. Returns where the pointer is over
 * the list (its clientY), null while off it, for the list's own pointer events to keep.
 */
function useReorder(list: RefObject<HTMLUListElement | null>, order: string, onHover?: (key: string | null) => void) {
  const pointer = useRef<number | null>(null)
  const shown = useRef(order)
  const before = useRef<Map<string, number> | null>(null)
  // Read during the render that changes the order, while the page still has the old one.
  if (order !== shown.current && before.current === null) before.current = rowTops(list.current)
  useLayoutEffect(() => {
    if (order === shown.current) return
    shown.current = order
    const was = before.current
    before.current = null
    const el = list.current
    if (!el) return
    const rows = leaderRows(el)
    const boxes = rows.map((row) => row.getBoundingClientRect())
    const y = pointer.current
    if (y !== null && onHover) {
      const under = rows.find((_, i) => boxes[i]!.top <= y && y < boxes[i]!.bottom)
      onHover(under?.getAttribute(LEADER_ROW) ?? null)
    }
    if (!was || reducedMotion()) return
    rows.forEach((row, i) => {
      const from = was.get(row.getAttribute(LEADER_ROW)!)
      const dy = from === undefined ? 0 : from - boxes[i]!.top
      if (dy !== 0 && typeof row.animate === 'function') row.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { id: ROW_SLIDE, duration: REORDER_MS, easing: 'ease-out' })
    })
    // onHover is read as it is when the order changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order])
  return pointer
}

interface RowProps {
  satellite: Satellite
  now: number
  leader: boolean
  onOpen(satellite: Satellite): void
  onHover?: ((key: string | null) => void) | undefined
  onFocus?: ((key: string | null) => void) | undefined
}

function FlightRow({ satellite: s, now, leader, onOpen, onHover, onFocus }: RowProps) {
  const phase = orbitPhase(s, now)
  const Icon = PHASE_ICON[phase]
  const moons = moonWords(s.moons)
  const burn = s.fuel?.usdPerHour
  return (
    <li
      className={styles.row}
      data-phase={phase}
      data-leader={leader || undefined}
      {...{ [LEADER_ROW]: s.key }}
      onMouseEnter={() => onHover?.(s.key)}
      onFocus={() => onFocus?.(s.key)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) onFocus?.(null)
      }}
    >
      <div className={styles.line}>
        <span className={styles.icon} aria-hidden>
          <Icon size={16} />
        </span>
        <div className={styles.body}>
          <button type="button" className={styles.link} title={s.title} onClick={() => onOpen(s)} {...{ [ROW_TITLE]: '' }}>
            <span className={`body-md ${styles.title}`}>{s.title}</span>
          </button>
          <div className={styles.meta}>
            <span className={styles.badge} style={{ color: hostColor(s.provider) }} aria-hidden>
              <HostMark provider={s.provider} size={11} />
            </span>
            <span className="body-sm secondary">
              {stateLine(s, phase, now)}
              {moons ? ` · ${moons}` : ''}
            </span>
          </div>
          {s.step && phase === OrbitPhase.Working && <span className={`body-xs tertiary ${styles.step}`}>{s.step}</span>}
        </div>
        {burn != null && burn > 0 && (
          <span className={`body-xs ${s.fuel?.runaway ? 'warning' : 'tertiary'} ${styles.burn}`} title="Burn at API list price">
            {`${formatUsd(burn)}/h`}
          </span>
        )}
      </div>
    </li>
  )
}
