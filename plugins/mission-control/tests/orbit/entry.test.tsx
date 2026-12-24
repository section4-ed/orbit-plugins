// @vitest-environment jsdom
import { act, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ProjectCall } from '../../sdk/orbit-projects-v0.0.2'
import { OrbitView } from '../../src/orbit/entry'

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver

afterEach(() => document.body.replaceChildren())

/** Orbit's connect and save, with the save held until `land` is called. */
function host() {
  let revision = 1
  let land = () => {}
  const order: string[] = []
  const call = vi.fn(async (...[method]: ProjectCall) => {
    if (method === 'connect') {
      order.push(`connect@${revision}`)
      return { identity: { workspaceId: 'w', userId: 'u' }, revision, book: { entries: {} }, preferences: null, anchor: null, provider: 'codex', sessions: { revision: 1, families: [] } }
    }
    if (method === 'save') {
      await new Promise<void>((resolve) => (land = resolve))
      order.push('saved')
      return ++revision
    }
    return new Promise(() => {})
  })
  return { api: { call }, order, land: () => land() }
}

describe('OrbitView', () => {
  it('opens again only after the last view’s final save lands, so it reads the revision that save made', async () => {
    const { api, order, land } = host()
    const view = render(<OrbitView key={1} api={api} kind="tab" />)
    // Let it connect and tick once, which keeps today's ledger.
    await act(async () => {})
    await act(async () => {})
    view.rerender(<OrbitView key={2} api={api} kind="tab" />)
    await act(async () => {})
    expect(order).toEqual(['connect@1'])
    await act(async () => land())
    await act(async () => {})
    expect(order).toEqual(['connect@1', 'saved', 'connect@2'])
  })
})
