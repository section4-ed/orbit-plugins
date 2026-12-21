// @vitest-environment jsdom
import { act, render } from '@testing-library/react'
import { createRef, useRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LEADER_ROW, LeaderLine, ROW_SLIDE, leaderPath, nearestToList, SWITCH_MARGIN, type Edges, type LeaderHandle } from '../../src/view/LeaderLine'
import { FIELD_SIZE, OrbitPhase, SATELLITE_RADIUS, type SatellitePlace } from '../../src/game/orbit'

// jsdom has no ResizeObserver: a stand-in that never reports, so only the tests' own calls measure.
if (!('ResizeObserver' in globalThis)) {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
}

const at = (x: number, y: number, phase = OrbitPhase.Working): SatellitePlace => ({ x, y, radius: 0, angle: 0, phase })
const box = (left: number, top: number, right: number, bottom: number): Edges => ({ left, top, right, bottom })

describe('nearestToList', () => {
  const list = box(0, 0, 200, 300)
  // The field starts at the list's right edge, a pixel a field unit: a satellite's x is its distance from the list.
  const field = { left: 200, top: 0, scale: 1 }
  const rows = new Map([
    ['a', box(0, 0, 200, 40)],
    ['b', box(0, 40, 200, 80)],
    ['c', box(0, 320, 200, 360)],
    ['d', box(0, 80, 200, 120)],
  ])

  it('picks the satellite drawn nearest the list', () => {
    expect(nearestToList(new Map([['a', at(300, 10)], ['b', at(120, 200)], ['d', at(180, 20)]]), { field, list, rows })).toBe('b')
  })

  it('measures to the list box, so one level with the list beats one further off below it', () => {
    // b is further right but beside the list; a is nearer in x but 300 below the list's bottom.
    expect(nearestToList(new Map([['a', at(40, 600)], ['b', at(100, 150)]]), { field, list, rows })).toBe('b')
  })

  it('passes over a row scrolled out of the list and a satellite with no row', () => {
    expect(nearestToList(new Map([['a', at(300, 10)], ['c', at(10, 10)], ['x', at(5, 5)]]), { field, list, rows })).toBe('a')
  })

  it('passes over landed, dormant and struggling satellites', () => {
    for (const still of [OrbitPhase.Landed, OrbitPhase.Dormant, OrbitPhase.Struggling]) {
      const places = new Map([['a', at(300, 10)], ['b', at(20, 60, still)]])
      expect(nearestToList(places, { field, list, rows })).toBe('a')
    }
    // A falling one and a crashing one are still moving.
    expect(nearestToList(new Map([['a', at(300, 10)], ['b', at(20, 60, OrbitPhase.Decaying)]]), { field, list, rows })).toBe('b')
    expect(nearestToList(new Map([['a', at(300, 10)], ['d', at(20, 60, OrbitPhase.Crashing)]]), { field, list, rows })).toBe('d')
    // A crashed one stands still but needs Chad, so it can take the line.
    expect(nearestToList(new Map([['a', at(300, 10)], ['b', at(20, 60, OrbitPhase.Crashed)]]), { field, list, rows })).toBe('b')
  })

  it('moves on to whichever moving satellite comes nearest as they lap, once it is clearly nearer', () => {
    expect(nearestToList(new Map([['a', at(100, 10)], ['b', at(140, 60)]]), { field, list, rows })).toBe('a')
    // Barely nearer: the line stays where it is, so two side by side never flicker between them.
    expect(nearestToList(new Map([['a', at(100, 10)], ['b', at(100 - SWITCH_MARGIN / 2, 60)]]), { field, list, rows }, 'a')).toBe('a')
    expect(nearestToList(new Map([['a', at(160, 10)], ['b', at(120, 60)]]), { field, list, rows }, 'a')).toBe('b')
    // One that stops moving (it landed) lets go at once.
    expect(nearestToList(new Map([['a', at(90, 10, OrbitPhase.Landed)], ['b', at(120, 60)]]), { field, list, rows }, 'a')).toBe('b')
  })

  it('has none when no satellite has a row on show', () => {
    expect(nearestToList(new Map([['c', at(10, 10)], ['x', at(10, 10)]]), { field, list, rows })).toBeNull()
  })
})

describe('leaderPath', () => {
  const field = { left: 200, top: 0, scale: 2 }
  const list = box(0, 0, 180, 400)

  it('leaves a short row level with its middle, runs out of the list, and stops short of the satellite', () => {
    // The satellite at (300, 200) in the stage: straight right of the stub's end, 88px on.
    const d = leaderPath(box(0, 186, 180, 214), at(50, 100), { field, list })
    const rim = SATELLITE_RADIUS * field.scale + 5
    expect(d).toBe(`M 180.0 200.0 H 192.0 L ${(300 - rim).toFixed(1)} 200.0`)
  })

  it('leaves a tall row (a question open under it) level with its title, from the list\'s edge', () => {
    expect(leaderPath(box(10, 100, 170, 400), at(50, 100), { field, list })).toMatch(/^M 180\.0 118\.0 H 192\.0 /)
  })

  it('keeps its start inside the list when the row is partly scrolled out', () => {
    expect(leaderPath(box(0, -30, 180, 10), at(50, 100), { field, list })).toMatch(/^M 180\.0 0\.0 H 192\.0 /)
  })

  it('stops at the stub when the satellite is closer than its rim', () => {
    expect(leaderPath(box(0, 186, 180, 214), at(-3, 100), { field, list })).toBe('M 180.0 200.0 H 192.0 L 192.0 200.0')
  })
})

/** Gives an element a fixed box, counting how often it is read. */
function placeAt(el: Element, r: Edges, reads: { count: number }) {
  el.getBoundingClientRect = () => {
    reads.count += 1
    return { ...r, x: r.left, y: r.top, width: r.right - r.left, height: r.bottom - r.top, toJSON: () => r } as DOMRect
  }
}

/** A stage with a list of rows `keys` (40px each from the top, 180px wide: the line leaves each 18px down) and the line, as GameView lays them out. */
function Stage({ keys, pointed, handle, onLeader = () => {} }: { keys: string[]; pointed: string | null; handle: React.Ref<LeaderHandle>; onLeader?(key: string | null): void }) {
  const list = useRef<HTMLDivElement>(null)
  return (
    <div data-testid="stage">
      <div ref={list} data-testid="list">
        <div>
          <ul>
            {keys.map((k) => (
              <li key={k} {...{ [LEADER_ROW]: k }}>
                {k}
              </li>
            ))}
          </ul>
        </div>
      </div>
      <LeaderLine pointed={pointed} list={list} handle={handle} onLeader={onLeader} />
    </div>
  )
}

describe('LeaderLine', () => {
  afterEach(() => vi.restoreAllMocks())

  /** The stage at the page's origin, the list 400px tall, the field FIELD_SIZE * 2 px wide at x 200: rows `scroll` px up. */
  function layOut(container: HTMLElement, scroll = 0) {
    const reads = { count: 0 }
    const svg = container.querySelector('svg')!
    placeAt(svg, box(0, 0, 1200, 800), reads)
    placeAt(container.querySelector('[data-testid="list"]')!, box(0, 0, 180, 400), reads)
    container.querySelectorAll(`[${LEADER_ROW}]`).forEach((row, i) => placeAt(row, box(0, i * 40 - scroll, 180, i * 40 + 40 - scroll), reads))
    const field = document.createElement('div')
    placeAt(field, box(200, 0, 200 + FIELD_SIZE * 2, FIELD_SIZE * 2), reads)
    return { reads, field }
  }
  const path = (container: HTMLElement) => container.querySelector('path')!.getAttribute('d')
  const shown = (container: HTMLElement) => container.querySelector('svg')!.getAttribute('data-shown')

  it('points at the satellite nearest the list, quietly, until a row is pointed at', () => {
    const handle = createRef<LeaderHandle>()
    const onLeader = vi.fn()
    const { container, rerender } = render(<Stage keys={['a', 'b']} pointed={null} handle={handle} onLeader={onLeader} />)
    const { field } = layOut(container)
    const places = new Map([['a', at(150, 20)], ['b', at(40, 100)]])
    act(() => handle.current!.frame({ places, field }))
    expect(shown(container)).toBe('nearest')
    expect(onLeader).toHaveBeenLastCalledWith('b')
    expect(path(container)).toMatch(/^M 180\.0 58\.0 H 192\.0 L /)

    // Said once, not each frame.
    act(() => handle.current!.frame({ places, field }))
    expect(onLeader).toHaveBeenCalledTimes(1)
    rerender(<Stage keys={['a', 'b']} pointed="a" handle={handle} onLeader={onLeader} />)
    // At once, with no new frame from the field.
    expect(shown(container)).toBe('pointed')
    expect(onLeader).toHaveBeenLastCalledWith('a')
    expect(path(container)).toMatch(/^M 180\.0 18\.0 H 192\.0 L /)
  })

  it('follows its satellite each frame without measuring the page again', () => {
    const handle = createRef<LeaderHandle>()
    const { container } = render(<Stage keys={['a']} pointed="a" handle={handle} />)
    const { reads, field } = layOut(container)
    act(() => handle.current!.frame({ places: new Map([['a', at(100, 10)]]), field }))
    const first = path(container)
    const measured = reads.count
    act(() => handle.current!.frame({ places: new Map([['a', at(100, 200)]]), field }))
    act(() => handle.current!.frame({ places: new Map([['a', at(120, 210)]]), field }))
    expect(path(container)).not.toBe(first)
    expect(path(container)).toBe(leaderPath(box(0, 0, 180, 40), at(120, 210), { field: { left: 200, top: 0, scale: 2 }, list: box(0, 0, 180, 400) }))
    expect(reads.count).toBe(measured)
  })

  it('moves its start with the row when the list scrolls, before the next frame', () => {
    const handle = createRef<LeaderHandle>()
    const { container } = render(<Stage keys={['a', 'b', 'c']} pointed="c" handle={handle} />)
    const { field } = layOut(container)
    act(() => handle.current!.frame({ places: new Map([['c', at(100, 100)]]), field }))
    expect(path(container)).toMatch(/^M 180\.0 98\.0 /)
    layOut(container, 30)
    act(() => void container.querySelector('[data-testid="list"]')!.dispatchEvent(new Event('scroll')))
    expect(path(container)).toMatch(/^M 180\.0 68\.0 /)
  })

  it('follows rows as they slide, measuring each frame while they do and once after', () => {
    const handle = createRef<LeaderHandle>()
    const { container } = render(<Stage keys={['a', 'b', 'c']} pointed="c" handle={handle} />)
    const { field } = layOut(container)
    const list = container.querySelector<HTMLElement>('[data-testid="list"]')!
    const frame = () => act(() => handle.current!.frame({ places: new Map([['c', at(100, 100)]]), field }))
    frame()
    expect(path(container)).toMatch(/^M 180\.0 98\.0 /)
    // A reorder's slide moves rows with no resize, scroll or DOM change.
    let slides = [{ id: ROW_SLIDE }]
    list.getAnimations = () => slides as Animation[]
    layOut(container, 20)
    frame()
    expect(path(container)).toMatch(/^M 180\.0 78\.0 /)
    slides = []
    layOut(container, 40)
    frame()
    expect(path(container)).toMatch(/^M 180\.0 58\.0 /)
    // Once still, the boxes are kept again.
    layOut(container, 60)
    frame()
    expect(path(container)).toMatch(/^M 180\.0 58\.0 /)
  })

  it('shows nothing for a pointed row whose satellite is not in the field', () => {
    const handle = createRef<LeaderHandle>()
    const onLeader = vi.fn()
    const { container } = render(<Stage keys={['a']} pointed="a" handle={handle} onLeader={onLeader} />)
    const { field } = layOut(container)
    act(() => handle.current!.frame({ places: new Map([['z', at(100, 100)]]), field }))
    expect(shown(container)).toBeNull()
    expect(onLeader).not.toHaveBeenCalled()
  })
})
