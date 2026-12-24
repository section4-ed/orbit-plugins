import { useCallback, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { ActivityClock, type DetailCache, ProjectHeading, ProjectPartView } from './ProjectSection'
import { captureAnchor, findSessionNavigation, restoreAnchor, sessionNavigationSelector, type Anchor } from './scroll'
import { StackHeights, stackLayout, type StackJump, type StackSection, type SectionCache } from './stackLayout'
import type { Positions } from './Monitor'

const overscan = 550
const blockSelector = '[data-stack-index]'
const blockAt = (root: HTMLElement, index: number) => root.querySelector<HTMLElement>(`[data-stack-index="${index}"]`)
const tabStops = (node: HTMLElement) => Array.from(node.querySelectorAll<HTMLElement>(
  'button, a[href], input, select, textarea, summary, [tabindex]',
)).filter(control => control.tabIndex >= 0 && !control.matches(':disabled') && control.getClientRects().length)

export function ProjectStack({ sections, query, all, jump, positions, saveAnchor, locked, children }: {
  sections: StackSection[], query: string, all: boolean, jump: StackJump | null, positions: Positions,
  saveAnchor: (anchor: Anchor) => void, locked: { inert?: string }, children: ReactNode,
}) {
  const root = useRef<HTMLDivElement>(null)
  const measurements = useMemo(() => new Map<string, number>(), [])
  const cache = useMemo<SectionCache>(() => new WeakMap(), [query, all, jump])
  const layout = useMemo(() => stackLayout(sections, query, all, jump, cache), [sections, query, all, jump, cache])
  const heights = useMemo(() => new StackHeights(layout, measurements), [layout, measurements])
  const [viewport, setViewport] = useState({ top: 0, height: 700 })
  const latestViewport = useRef(viewport)
  const [focusKey, setFocusKey] = useState<string | null>(null)
  const [keyboardIndex, setKeyboardIndex] = useState<number | null>(null)
  const [details, setDetails] = useState<ReadonlyMap<string, string>>(new Map())
  const detailCache = useMemo<DetailCache>(() => new Map(), [])
  const selectDetail = useCallback((project: string, issue: string | null) => {
    const previous = details.get(project)
    if (previous) detailCache.delete(previous)
    const next = new Map(details)
    if (issue === null) next.delete(project)
    else next.set(project, issue)
    setDetails(next)
  }, [details, detailCache])
  const [, redraw] = useState(0)
  const observer = useRef<ResizeObserver>()
  const observed = useRef(new Set<Element>())
  const previousLayout = useRef<typeof layout>()
  const previousPositions = useRef<Positions>()
  const scrollEvent = useRef(false)
  const restoredTop = useRef<number>()
  const visualAnchor = useRef<Anchor | null>(null)
  const resized = useRef(false)

  const searching = !!query.trim()
  const changed = previousLayout.current !== layout || previousPositions.current !== positions
  const pendingJump = changed && !searching && jump && jump !== positions.appliedJump ? jump : null
  const anchor: Anchor | null = changed
    ? pendingJump ? { ...pendingJump, offset: -4, top: 0 } : searching ? positions.search : positions.normal
    : resized.current ? visualAnchor.current : null
  const location = anchor && layout.locate(anchor)
  const focusLocation = changed && positions.focusAnchor && layout.locate(positions.focusAnchor)
  const totalHeight = heights.top(layout.blocks.length)
  // Render a distant restoration target in the same commit that applies the scroll.
  const estimatedTop = location
    ? heights.top(location.index) - (layout.blocks[location.index]!.part
        ? heights.size(layout.blocks[location.index]!.project.first) : 0) + (location.exact ? anchor!.offset : 0)
    : anchor?.top ?? (changed ? 0 : viewport.top)
  const top = Math.min(Math.max(0, estimatedTop), Math.max(0, totalHeight + 32 - viewport.height))
  const first = heights.at(Math.max(0, top - overscan))
  const last = heights.at(top + viewport.height + overscan)
  const visible = new Set<number>()
  for (let index = first; index >= 0 && index <= last; index++) visible.add(index)
  for (const index of [location?.index, focusLocation && focusLocation.index, focusKey && layout.keys.get(focusKey), keyboardIndex]) {
    if (typeof index === 'number' && layout.blocks[index]) visible.add(index)
  }
  const projects = new Map<number, number[]>()
  for (const index of [...visible].sort((a, b) => a - b)) {
    const { project } = layout.blocks[index]!
    const parts = projects.get(project.first) ?? []
    if (index !== project.first) parts.push(index)
    projects.set(project.first, parts)
  }

  function record(value: Anchor) {
    if (searching) positions.search = value
    else {
      positions.normal = value
      saveAnchor(value)
    }
  }

  function syncViewport(el: HTMLDivElement) {
    const top = el.scrollTop
    const height = el.clientHeight || 700
    if (latestViewport.current.top === top && latestViewport.current.height === height) return
    latestViewport.current = { top, height }
    setViewport(latestViewport.current)
  }

  useLayoutEffect(() => {
    const el = root.current!
    for (const key of measurements.keys()) if (!layout.keys.has(key)) measurements.delete(key)
    if (typeof ResizeObserver === 'undefined') return
    const resize = new ResizeObserver(entries => {
      let updated = false
      for (const { target, borderBoxSize } of entries) {
        if (target === el) {
          syncViewport(el)
          continue
        }
        const block = target as HTMLElement
        const index = Number(block.dataset.stackIndex)
        const item = layout.blocks[index]
        const height = borderBoxSize[0]?.blockSize ?? block.getBoundingClientRect().height
        if (!item || height <= 0) continue
        measurements.set(item.key, height)
        if (heights.set(index, height + item.padding)) updated = true
      }
      if (updated) {
        resized.current = el.scrollTop > 0 && !scrollEvent.current && el.scrollTop === restoredTop.current
        redraw(value => value + 1)
      }
    })
    observer.current = resize
    resize.observe(el)
    return () => {
      resize.disconnect()
      observed.current.clear()
      observer.current = undefined
    }
  }, [layout, heights, measurements])

  useLayoutEffect(() => {
    const el = root.current!
    let restoredAnchor: Anchor | null = null
    if (changed || resized.current) {
      if (anchor) {
        const exact = restoreAnchor(el, anchor)
        if (exact) restoredAnchor = anchor
        if (pendingJump && exact) {
          positions.appliedJump = pendingJump
          record({ ...anchor, top: el.scrollTop })
        }
      } else if (changed) el.scrollTop = 0
      if (!jump) positions.appliedJump = undefined
      if (changed && positions.focusAnchor) {
        const action = findSessionNavigation(el, positions.focusAnchor)
        // Keep the request pending when the fallback card will move into its issue.
        const section = focusLocation && layout.blocks[focusLocation.index]?.project.content.config
        const interim = positions.focusAnchor.issueId && !action?.closest('[data-issue-id]') && section && section.loading
        if (action && !interim) {
          action.focus({ preventScroll: true })
          positions.focusAnchor = undefined
        }
      }
      previousLayout.current = layout
      previousPositions.current = positions
      resized.current = false
    }
    if (changed || scrollEvent.current || restoredTop.current !== el.scrollTop) {
      visualAnchor.current = restoredAnchor ?? captureAnchor(el)
      if (scrollEvent.current && visualAnchor.current) record(visualAnchor.current)
      scrollEvent.current = false
    }
    restoredTop.current = el.scrollTop
    syncViewport(el)

    const resize = observer.current
    if (resize) {
      const mounted = new Set(el.querySelectorAll(blockSelector))
      for (const node of observed.current) if (!mounted.has(node)) resize.unobserve(node)
      for (const node of mounted) if (!observed.current.has(node)) resize.observe(node)
      observed.current = mounted
    }
  })

  function tab(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'Tab' || event.ctrlKey || event.altKey || event.metaKey) return
    const el = event.currentTarget
    const target = event.target as HTMLElement
    const block = target.closest<HTMLElement>(blockSelector)
    if (!block) return
    const direction = event.shiftKey ? -1 : 1
    const controls = tabStops(block)
    if (target !== (event.shiftKey ? controls[0] : controls.at(-1))) return
    for (let index = Number(block.dataset.stackIndex) + direction; layout.blocks[index]; index += direction) {
      const { part } = layout.blocks[index]!
      if (part?.kind === 'loading' || part?.kind === 'empty') continue
      const mounted = blockAt(el, index)
      if (mounted && tabStops(mounted).length) return // Native Tab handles contiguous mounted controls.
      if (mounted) continue
      flushSync(() => setKeyboardIndex(index))
      const next = blockAt(el, index)
      const nextControls = next && tabStops(next)
      const control = nextControls && (event.shiftKey ? nextControls.at(-1) : nextControls[0])
      if (!control) continue
      event.preventDefault()
      control.focus({ preventScroll: true })
      control.scrollIntoView({ block: 'nearest' })
      break
    }
    setKeyboardIndex(null)
  }

  return <div className="stack-scroll" {...locked} ref={root}
    onScroll={event => {
      const el = event.currentTarget
      if (el.scrollTop === restoredTop.current) return
      scrollEvent.current = true
      resized.current = false
      syncViewport(el)
    }}
    onFocusCapture={event => {
      const node = (event.target as HTMLElement).closest<HTMLElement>(blockSelector)
      setFocusKey(node ? layout.blocks[Number(node.dataset.stackIndex)]?.key ?? null : null)
    }}
    onBlurCapture={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setFocusKey(null)
    }}
    onKeyDown={tab}
    onClickCapture={event => {
      const action = (event.target as Element).closest<HTMLElement>(sessionNavigationSelector)
      if (!action) return
      const selected = captureAnchor(event.currentTarget, action)
      if (selected) { positions.focusAnchor = selected; record(selected) }
    }}>
    <ActivityClock>
      {!!layout.blocks.length && <div className="stack-window" style={{ height: totalHeight }}>
        {[...projects].map(([index, parts]) => {
          const { project } = layout.blocks[index]!
          const { content } = project
          const { config } = content
          const id = config.project.id
          const headingTop = heights.top(index)
          const bodyTop = headingTop + heights.size(index) - layout.blocks[index]!.padding
          return <section className="project stack-project" key={id} data-project-id={id} aria-label={config.project.name}
            style={{ top: headingTop, height: heights.top(project.end) - headingTop }}>
            <ProjectHeading content={content} index={index}/>
            {content.expanded && <div className="project-body stack-body" style={{ top: bodyTop - headingTop }}>
              {parts.map(partIndex => {
                const block = layout.blocks[partIndex]!
                return <div className="stack-part" key={block.key} data-stack-index={partIndex}
                  style={{ top: heights.top(partIndex) - bodyTop }}>
                  <ProjectPartView part={block.part!} config={config} detail={details.get(id) ?? null}
                    setDetail={selectDetail} detailCache={detailCache}/>
                </div>
              })}
            </div>}
          </section>
        })}
      </div>}
    </ActivityClock>
    {children}
    {sections.length > 0 && searching && layout.blocks.length === 0 && <div className="stack-empty no-results" role="status">No matches</div>}
  </div>
}
