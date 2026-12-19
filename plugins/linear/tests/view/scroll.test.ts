// @vitest-environment jsdom
import { expect, it } from 'vitest'
import { captureAnchor, readAnchor, restoreAnchor } from '../../src/view/scroll'

function monitor() {
  const root = document.createElement("div")
  root.innerHTML = '<section data-project-id="report"><header data-project-heading></header><div data-issue-id="endpoint"><div data-issue-row></div><article data-card-ref="family"><button data-session-ref="family"></button></article></div></section>'
  root.scrollTop = 220
  const bounds = (node: Element, top: number, height: number) => {
    node.getBoundingClientRect = () => new DOMRect(0, top, 360, height)
  }
  bounds(root, 100, 500)
  bounds(root.querySelector('section')!, -120, 900)
  bounds(root.querySelector('header')!, 100, 48)
  bounds(root.querySelector('[data-issue-row]')!, 104, 32)
  const card = root.querySelector('article')!
  bounds(card, 136, 82)
  return { root, card, bounds }
}

it('retains an opaque card and its offset behind the sticky header through a late insertion', () => {
  const { root, card, bounds } = monitor()
  const anchor = captureAnchor(root)
  expect(anchor).toEqual({ projectId:'report', issueId:'endpoint', ref:'family', offset:12, top:220 })
  bounds(card, 198, 82)
  restoreAnchor(root, anchor!)
  expect(root.scrollTop).toBe(282)
})

it('restores the issue in place of a missing card and falls back to the saved scroll top if the project disappears', () => {
  const { root, card, bounds } = monitor()
  const anchor = captureAnchor(root)!
  card.remove()
  bounds(root.querySelector('[data-issue-row]')!, 183, 26)
  restoreAnchor(root, anchor)
  expect(root.scrollTop).toBe(255)
  root.replaceChildren()
  restoreAnchor(root, anchor)
  expect(root.scrollTop).toBe(220)
})

it('ignores invalid persisted offsets and preserves the complete opaque reference verbatim', () => {
  const raw = { projectId: 'report', issueId:'endpoint', ref:'a["test"]', offset:-44, top:121 }
  expect(readAnchor(raw)).toEqual(raw)
  expect(readAnchor({...raw, top: -8})).toBeNull()
  expect(readAnchor({...raw, offset: Infinity})).toBeNull()
  expect(readAnchor(null)).toBeNull()
})
