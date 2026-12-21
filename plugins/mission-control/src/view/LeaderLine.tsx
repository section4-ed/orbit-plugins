import { useEffect, useImperativeHandle, useLayoutEffect, useRef, type Ref, type RefObject } from 'react'
import { FIELD_SIZE, OrbitPhase, SATELLITE_RADIUS, type SatellitePlace } from '../game/orbit'
import type { FieldFrame } from './OrbitField'
import styles from './LeaderLine.module.css'

/**
 * The leader line from the session list to the orbit field: from a row, out of the list's edge, to the satellite it
 * names. The field hands it every frame it draws (FieldFrame); the line is set straight on its path, never through a
 * render, and the boxes it is drawn between are measured only when they can have moved (a resize, the list scrolling or
 * its rows changing), not each frame.
 */

/** A box in the stage's pixels, by its edges (sceneNav.ts has boxes by corner and size). */
export interface Edges {
  left: number
  top: number
  right: number
  bottom: number
}

/** Where the line is drawn between, in the stage's pixels: the field (its top left, and pixels per field unit), the list's visible box, and each row's box by satellite key. */
export interface LeaderLayout {
  field: { left: number; top: number; scale: number }
  list: Edges
  rows: ReadonlyMap<string, Edges>
}

/** The attribute naming the satellite a list row stands for: the rows the line can start from. */
export const LEADER_ROW = 'data-leader-row'

/** The id of a row's slide to its new place when the list reorders: the line follows rows while one runs. */
export const ROW_SLIDE = 'row-slide'

/** The rows under `root` (LEADER_ROW), in their order on the page. */
export const leaderRows = (root: ParentNode | null | undefined): HTMLElement[] => [...(root?.querySelectorAll<HTMLElement>(`[${LEADER_ROW}]`) ?? [])]

/** The row under `root` standing for satellite `key`, when it is on the page. */
export const leaderRow = (root: ParentNode | null | undefined, key: string): HTMLElement | null =>
  root?.querySelector<HTMLElement>(`[${LEADER_ROW}="${CSS.escape(key)}"]`) ?? null

/** How far down a row the line leaves it: level with its title's first line, or its middle if the row is shorter. */
const ROW_ANCHOR = 18

/** How far the line runs straight out of the list before it turns for its satellite. */
const STUB = 12

/** The gap left between the line's end and its satellite's rim, past the rim's own radius (at least the button's 18px minimum). */
const RIM_GAP = 5

/** Whether a row shows in the list, at least in part. */
const shows = (row: Edges, list: Edges): boolean => row.bottom > list.top && row.top < list.bottom

/** The phases the idle line may point at: the moving ones (working its lap, falling, crashing) and crashed ones, which need you. Landed, dormant and struggling ones never take it. */
const POINTABLE: ReadonlySet<OrbitPhase> = new Set([OrbitPhase.Working, OrbitPhase.Decaying, OrbitPhase.Crashing, OrbitPhase.Crashed])

/** How much nearer (field units) another satellite must be before the idle line leaves the one it points at, so two side by side never make it flicker. */
export const SWITCH_MARGIN = 4

/** How far (stage pixels) a satellite's centre is from the list's visible box: 0 inside it. */
function distanceToList(place: SatellitePlace, { field, list }: Pick<LeaderLayout, 'field' | 'list'>): number {
  const x = field.left + place.x * field.scale
  const y = field.top + place.y * field.scale
  return Math.hypot(Math.max(0, list.left - x, x - list.right), Math.max(0, list.top - y, y - list.bottom))
}

/**
 * The satellite the line points at while no row is hovered or focused: of the moving and crashed ones whose rows show in
 * the list, the one drawn nearest the list's box (so both ends of the line are always in view). It changes as they move, once another is SWITCH_MARGIN nearer than the one it points at (`current`);
 * a landed, dormant or struggling one never takes it (landed ones sit on the outer ring, so one would often hold it).
 */
export function nearestToList(places: ReadonlyMap<string, SatellitePlace>, layout: Pick<LeaderLayout, 'field' | 'list' | 'rows'>, current: string | null = null): string | null {
  const candidate = (key: string, place: SatellitePlace): boolean => {
    const row = layout.rows.get(key)
    return row !== undefined && POINTABLE.has(place.phase) && shows(row, layout.list)
  }
  let best: string | null = null
  let bestD = Infinity
  for (const [key, place] of places) {
    if (!candidate(key, place)) continue
    const d = distanceToList(place, layout)
    if (d >= bestD) continue
    best = key
    bestD = d
  }
  const held = current === null ? undefined : places.get(current)
  return held && candidate(current!, held) && distanceToList(held, layout) - bestD < SWITCH_MARGIN * layout.field.scale ? current : best
}

/**
 * The line from a row to its satellite, as an SVG path in the stage's pixels: out of the list's right edge level with the
 * row's title (ROW_ANCHOR, kept inside the list's visible part), straight on for STUB, then to just short of the
 * satellite's rim.
 */
export function leaderPath(row: Edges, place: SatellitePlace, layout: Pick<LeaderLayout, 'field' | 'list'>): string {
  const { field, list } = layout
  const y = Math.min(list.bottom, Math.max(list.top, Math.min((row.top + row.bottom) / 2, row.top + ROW_ANCHOR)))
  const turn = list.right + STUB
  const sx = field.left + place.x * field.scale
  const sy = field.top + place.y * field.scale
  const dx = sx - turn
  const dy = sy - y
  const length = Math.hypot(dx, dy)
  const rim = Math.max(9, SATELLITE_RADIUS * field.scale) + RIM_GAP
  const k = length > rim ? (length - rim) / length : 0
  const n = (v: number) => v.toFixed(1)
  return `M ${n(list.right)} ${n(y)} H ${n(turn)} L ${n(turn + dx * k)} ${n(y + dy * k)}`
}

/** Takes each frame the field draws. */
export interface LeaderHandle {
  frame(frame: FieldFrame): void
}

export interface LeaderLineProps {
  /** The satellite whose row is hovered or focused; null for the one nearest the list. */
  pointed: string | null
  /** The list's scrolling element, holding its rows (LEADER_ROW). */
  list: RefObject<HTMLElement | null>
  /** Takes the field's frames (OrbitField's onFrame). */
  handle: Ref<LeaderHandle>
  /** The satellite the line is drawn to, when that changes: null while none is drawn. Its row is marked by it. */
  onLeader(key: string | null): void
}

/**
 * The line, over the stage it fills (its parent): a hovered or focused row's line, or else the line of the satellite
 * nearest the list, drawn quieter. Nothing while neither has a satellite in the field.
 */
export function LeaderLine({ pointed, list, handle, onLeader }: LeaderLineProps) {
  const svg = useRef<SVGSVGElement>(null)
  const path = useRef<SVGPathElement>(null)
  const last = useRef<FieldFrame | null>(null)
  const layout = useRef<LeaderLayout | null>(null)
  // The rows watched for a change of size (a question unfolding under one moves every row below it).
  const resized = useRef<ResizeObserver | null>(null)
  const watched = useRef(new Set<Element>())
  // The satellite the line was last said to be drawn to (onLeader).
  const told = useRef<string | null>(null)
  const tell = useRef(onLeader)
  tell.current = onLeader
  // The satellite the idle line last pointed at, kept until another is clearly nearer (nearestToList).
  const nearest = useRef<string | null>(null)
  const pointedNow = useRef(pointed)
  pointedNow.current = pointed

  const measure = (frame: FieldFrame): LeaderLayout | null => {
    const stage = svg.current?.getBoundingClientRect()
    const el = list.current
    if (!stage || !el) return null
    const at = (r: DOMRect): Edges => ({ left: r.left - stage.left, top: r.top - stage.top, right: r.right - stage.left, bottom: r.bottom - stage.top })
    const field = frame.field.getBoundingClientRect()
    const rows = new Map<string, Edges>()
    const found = new Set<Element>(leaderRows(el))
    for (const row of found) {
      rows.set(row.getAttribute(LEADER_ROW)!, at(row.getBoundingClientRect()))
      // Only rows not yet watched: watching one again would report its size again, and measure again, without end.
      if (!watched.current.has(row)) resized.current?.observe(row)
    }
    for (const row of watched.current) if (!found.has(row)) resized.current?.unobserve(row)
    watched.current = found
    return { field: { left: field.left - stage.left, top: field.top - stage.top, scale: field.width / FIELD_SIZE }, list: at(el.getBoundingClientRect()), rows }
  }

  // Whether rows were sliding (a reorder's FLIP) at the last draw.
  const sliding = useRef(false)

  const draw = () => {
    const frame = last.current
    const line = path.current
    if (!frame || !line || !svg.current) return
    // Rows sliding move with no resize, scroll or DOM change: measured each frame while they do, and once more after.
    const slides = list.current?.getAnimations?.({ subtree: true }).some((a) => a.id === ROW_SLIDE) ?? false
    if (slides || sliding.current) layout.current = null
    sliding.current = slides
    layout.current ??= measure(frame)
    const at = layout.current
    if (at) nearest.current = nearestToList(frame.places, at, nearest.current)
    const key = at && (pointedNow.current ?? nearest.current)
    const place = key ? frame.places.get(key) : undefined
    const row = key ? at?.rows.get(key) : undefined
    const drawn = key && place && row ? key : null
    if (told.current !== drawn) {
      told.current = drawn
      tell.current(drawn)
    }
    if (!at || !place || !row) {
      svg.current.removeAttribute('data-shown')
      return
    }
    line.setAttribute('d', leaderPath(row, place, at))
    svg.current.setAttribute('data-shown', pointedNow.current ? 'pointed' : 'nearest')
  }

  useImperativeHandle(handle, () => ({
    frame(frame) {
      // A new field element (the tab drawn again) is measured afresh.
      if (last.current?.field !== frame.field) layout.current = null
      last.current = frame
      draw()
    },
  }))

  // A new hover or focus draws at once, not on the field's next frame (a second away under reduced motion).
  useLayoutEffect(draw, [pointed])

  // The boxes move only when something is resized, the list scrolls, or its rows come, go or reorder: then they are
  // measured again, and the line drawn from the last frame's places at once.
  useEffect(() => {
    const el = list.current
    const stage = svg.current?.parentElement
    if (!el || !stage) return
    const moved = () => {
      layout.current = null
      draw()
    }
    const observer = new ResizeObserver(moved)
    resized.current = observer
    observer.observe(stage)
    observer.observe(el)
    // Rows coming, going or reordering (moved in the DOM), not every change inside one.
    const isRow = (n: Node) => n instanceof Element && (n.hasAttribute(LEADER_ROW) || n.querySelector(`[${LEADER_ROW}]`) !== null)
    const rowsChanged = new MutationObserver((records) => {
      if (records.some((r) => [...r.addedNodes, ...r.removedNodes].some(isRow))) moved()
    })
    rowsChanged.observe(el, { childList: true, subtree: true })
    el.addEventListener('scroll', moved, { passive: true })
    return () => {
      observer.disconnect()
      resized.current = null
      watched.current = new Set()
      rowsChanged.disconnect()
      el.removeEventListener('scroll', moved)
    }
    // The list element is the same for the stage's life; draw reads through refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list])

  return (
    <svg ref={svg} className={styles.leader} aria-hidden focusable={false}>
      <path ref={path} className={styles.line} />
    </svg>
  )
}
