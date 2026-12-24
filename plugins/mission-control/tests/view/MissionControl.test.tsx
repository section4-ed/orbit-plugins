// @vitest-environment jsdom
import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { DEFAULT_PREFERENCES } from '../../src/game/preferences'
import { SatelliteState, type Satellite } from '../../src/game/types'
import { MissionControl, TICK_MS } from '../../src/view/MissionControl'

const NOW = new Date(2026, 11, 21, 15, 0, 0).getTime()

const working = (key: string): Satellite => ({ key, ref: key, title: key, provider: 'claude', state: SatelliteState.Working, since: NOW, background: false, moons: [] })

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
})

afterEach(() => {
  vi.useRealTimers()
  document.body.replaceChildren()
})

describe('MissionControl', () => {
  const watch = (satellites: Satellite[], seconds: number) => {
    vi.useFakeTimers({ now: NOW })
    const onPreferences = vi.fn()
    render(<MissionControl satellites={satellites} preferences={DEFAULT_PREFERENCES} onPreferences={onPreferences} onOpen={async () => {}} />)
    act(() => vi.advanceTimersByTime(seconds * TICK_MS))
    return onPreferences
  }

  it('keeps today’s ledger once and saves nothing more while nothing scores', () => {
    expect(watch([], 30)).toHaveBeenCalledTimes(1)
  })

  it('pops a save for a session answered and gone from the field', () => {
    vi.useFakeTimers({ now: NOW })
    const asking: Satellite = { ...working('ask'), title: 'Pick a branch', state: SatelliteState.NeedsYou, since: NOW - 30_000 }
    const props = { preferences: DEFAULT_PREFERENCES, onPreferences: vi.fn(), onOpen: async () => {} }
    const { rerender } = render(<MissionControl satellites={[asking]} {...props} />)
    act(() => vi.advanceTimersByTime(TICK_MS))
    rerender(<MissionControl satellites={[]} {...props} />)
    act(() => vi.advanceTimersByTime(TICK_MS))
    expect(screen.getByText('Saved Pick a branch, +5')).toBeTruthy()
  })

  it('keeps the points as a working session scores them', () => {
    const onPreferences = watch([working('a')], 30)
    expect(onPreferences.mock.calls.length).toBeGreaterThan(1)
    expect(onPreferences.mock.lastCall![0].ledger.played).toBeGreaterThan(0)
  })
})
