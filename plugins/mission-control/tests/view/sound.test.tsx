// @vitest-environment jsdom
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DECAY_MS } from '../../src/game/orbit'
import { DORMANT_AFTER_MS } from '../../src/game/score'
import { Cue, CUE_GAP_MS, cuesBetween, humLevel, PITCH, SoundEngine, type SoundContext } from '../../src/game/sound'
import { SatelliteState, type Satellite } from '../../src/game/types'
import { SoundToggle } from '../../src/view/SoundToggle'
import { useMissionSound } from '../../src/view/useSound'

const NOW = Date.parse('2026-12-14T15:00:00Z')
const MINUTE_MS = 60_000

const sat = (key: string, state: SatelliteState, since: number, over: Partial<Satellite> = {}): Satellite => ({
  key,
  ref: key,
  title: key,
  provider: 'claude',
  state,
  since,
  background: false,
  dormant: false,
  moons: [],
  ...over,
})
const working = (key: string) => sat(key, SatelliteState.Working, NOW - MINUTE_MS)
const waiting = (key: string, since: number, over: Partial<Satellite> = {}) => sat(key, SatelliteState.NeedsYou, since, over)
const landed = (key: string, since: number) => sat(key, SatelliteState.Landed, since)
const frame = (satellites: Satellite[], now = NOW) => ({ satellites, now })

describe('cuesBetween', () => {
  it('sounds nothing for the field as the tab opens on it', () => {
    expect(cuesBetween(null, frame([waiting('a', NOW - MINUTE_MS), landed('b', NOW)]))).toEqual([])
  })

  it('pings once for new live waits, however many arrive, and not again while they wait on the same ask', () => {
    const before = frame([working('a'), working('b')])
    const after = frame([waiting('a', NOW), waiting('b', NOW)], NOW + 1000)
    expect(cuesBetween(before, after)).toEqual([Cue.Wait])
    expect(cuesBetween(after, frame(after.satellites, NOW + 2000))).toEqual([])
  })

  it('pings for a session waiting again after working, but not for activity while it waits', () => {
    const between = frame([working('a')])
    expect(cuesBetween(between, frame([waiting('a', NOW)]))).toEqual([Cue.Wait])
    // A side session's work moves the waiting card's `since`: still the same ask.
    expect(cuesBetween(frame([waiting('a', NOW - 5 * MINUTE_MS)]), frame([waiting('a', NOW)]))).toEqual([])
  })

  it('makes no sound for a dormant wait, whether main says so or its age does', () => {
    const before = frame([working('a'), working('b')])
    const after = frame([waiting('a', NOW, { dormant: true }), waiting('b', NOW - DORMANT_AFTER_MS - 1)])
    expect(cuesBetween(before, after)).toEqual([])
  })

  it('chimes for a new landing, not one already on the ring', () => {
    const before = frame([working('a'), landed('b', NOW - MINUTE_MS)])
    expect(cuesBetween(before, frame([landed('a', NOW), landed('b', NOW - MINUTE_MS)]))).toEqual([Cue.Landing])
    expect(cuesBetween(before, frame([working('a'), landed('b', NOW - MINUTE_MS)]))).toEqual([])
  })

  it('thuds for a wait that crashed between the frames, once', () => {
    const wait = waiting('a', NOW - DECAY_MS + 500)
    const before = frame([wait])
    const after = frame([wait], NOW + 1000)
    expect(cuesBetween(before, after)).toEqual([Cue.Crash])
    expect(cuesBetween(after, frame([wait], NOW + 2000))).toEqual([])
  })

  it('never thuds for a wait main has marked dormant', () => {
    const wait = waiting('a', NOW - DECAY_MS + 500, { dormant: true })
    expect(cuesBetween(frame([wait]), frame([wait], NOW + 1000))).toEqual([])
  })
})

describe('all clear', () => {
  it('sounds once when the last live wait is answered, and not when a wait only goes dormant', () => {
    const before = frame([waiting('a', NOW - MINUTE_MS), working('b')])
    const after = frame([working('a'), working('b')], NOW + 1000)
    expect(cuesBetween(before, after)).toEqual([Cue.AllClear])
    expect(cuesBetween(after, frame(after.satellites, NOW + 2000))).toEqual([])
    expect(cuesBetween(before, frame([waiting('a', NOW - MINUTE_MS, { dormant: true }), working('b')], NOW + 1000))).toEqual([])
    expect(cuesBetween(frame([working('a')]), frame([working('a')], NOW + 1000))).toEqual([])
  })

  it('plays one soft tone with sound on, and never twice for one clear', () => {
    const fake = fakeContext()
    const engine = new SoundEngine(() => fake.ctx)
    engine.update(frame([waiting('a', NOW - MINUTE_MS)]), true)
    expect(engine.update(frame([working('a')], NOW + 1000), true)).toEqual([Cue.AllClear])
    engine.update(frame([working('a')], NOW + 2000), true)
    engine.update(frame([working('a')], NOW + 3000), true)
    expect(fake.started).toEqual([...PITCH[Cue.AllClear]])
  })

  it('sets the tone’s pitch outright, so the node reads 659 Hz rather than its 440 Hz default', () => {
    const fake = fakeContext()
    const engine = new SoundEngine(() => fake.ctx)
    engine.preview(Cue.AllClear)
    expect(fake.values).toEqual([659])
  })

  it('plays nothing with sound off', () => {
    vi.useFakeTimers({ now: NOW })
    const make = vi.fn(() => fakeContext().ctx)
    const { rerender } = renderHook(({ sats }) => useMissionSound(sats, { on: false, volume: 0.5 }, make), { initialProps: { sats: [waiting('a', NOW - MINUTE_MS)] } })
    rerender({ sats: [working('a')] })
    act(() => vi.advanceTimersByTime(2000))
    expect(make).not.toHaveBeenCalled()
    vi.useRealTimers()
  })
})

describe('humLevel', () => {
  it('is silent with no live wait, and for most of a wait', () => {
    expect(humLevel([working('a')], NOW)).toBe(0)
    expect(humLevel([waiting('a', NOW - DECAY_MS / 2)], NOW)).toBe(0)
  })

  it('rises over the last stretch of the soonest wait still falling', () => {
    expect(humLevel([waiting('a', NOW - DECAY_MS * 0.8)], NOW)).toBeCloseTo(0.5)
    // The older wait is nearer its crash, so it sets the hum.
    expect(humLevel([waiting('b', NOW - DECAY_MS * 0.1), waiting('a', NOW - DECAY_MS * 0.9)], NOW)).toBeCloseTo(0.75)
  })

  it('stops once that wait has crashed, and ignores dormant waits', () => {
    expect(humLevel([waiting('a', NOW - DECAY_MS - 1000)], NOW)).toBe(0)
    expect(humLevel([waiting('a', NOW - DECAY_MS * 0.9, { dormant: true })], NOW)).toBe(0)
    // A crashed wait ahead of a falling one: the falling one hums.
    expect(humLevel([waiting('a', NOW - DECAY_MS - 1000), waiting('b', NOW - DECAY_MS * 0.8)], NOW)).toBeCloseTo(0.5)
  })
})

/** An AudioContext that records the oscillators it starts (by their first pitch) and whether it was closed. */
function fakeContext() {
  const started: number[] = []
  // What each oscillator's `.value` read as it started: what a spy on the node sees, not only what is scheduled.
  const values: (number | undefined)[] = []
  const param = (): { value?: number } & Record<string, ReturnType<typeof vi.fn>> => ({ setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn(), setTargetAtTime: vi.fn() })
  const node = () => ({ connect: vi.fn((to: unknown) => to) })
  const ctx = {
    currentTime: 0,
    state: 'running' as AudioContextState,
    destination: {},
    createGain: () => ({ ...node(), gain: param() }),
    createOscillator: () => {
      const frequency = param()
      return {
        ...node(),
        type: 'sine',
        frequency,
        start: () => {
          started.push(frequency.setValueAtTime!.mock.calls[0]![0] as number)
          values.push(frequency.value)
        },
        stop: vi.fn(),
      }
    },
    resume: vi.fn(async () => {}),
    close: vi.fn(async () => {
      ctx.state = 'closed'
    }),
  }
  return { ctx: ctx as unknown as SoundContext, started, values, close: ctx.close }
}

describe('SoundEngine', () => {
  it('makes no AudioContext while nothing sounds', () => {
    const make = vi.fn(() => fakeContext().ctx)
    const engine = new SoundEngine(make)
    engine.update(frame([working('a')]), true)
    engine.update(frame([working('a')], NOW + 1000), true)
    expect(make).not.toHaveBeenCalled()
  })

  it('plays the ping for a new wait, and nothing for the dormant one', () => {
    const fake = fakeContext()
    const engine = new SoundEngine(() => fake.ctx)
    engine.update(frame([working('a'), working('b')]), true)
    expect(engine.update(frame([waiting('a', NOW), waiting('b', NOW, { dormant: true })], NOW + 1000), true)).toEqual([Cue.Wait])
    expect(fake.started).toEqual([...PITCH[Cue.Wait]])
  })

  it('plays the chime for a landing and the thud for a crash', () => {
    const fake = fakeContext()
    const engine = new SoundEngine(() => fake.ctx)
    const wait = waiting('b', NOW - DECAY_MS + 500)
    engine.update(frame([working('a'), wait]), true)
    engine.update(frame([landed('a', NOW + 500), wait], NOW + 1000), true)
    expect(fake.started).toEqual(expect.arrayContaining([...PITCH[Cue.Landing], ...PITCH[Cue.Crash]]))
  })

  it('starts the hum as a wait nears its crash', () => {
    const fake = fakeContext()
    const engine = new SoundEngine(() => fake.ctx)
    engine.update(frame([waiting('a', NOW - DECAY_MS * 0.9)]), true)
    expect(fake.started).toEqual([...PITCH.hum])
  })

  it('plays nothing while the window is hidden, and nothing that happened then once it shows again', () => {
    const fake = fakeContext()
    const engine = new SoundEngine(() => fake.ctx)
    engine.update(frame([working('a')]), true)
    expect(engine.update(frame([waiting('a', NOW)], NOW + 1000), false)).toEqual([])
    expect(engine.update(frame([waiting('a', NOW)], NOW + 2000), true)).toEqual([])
    expect(fake.started).toEqual([])
  })

  it('plays a cue at most once in CUE_GAP_MS, however often it is due', () => {
    const fake = fakeContext()
    const engine = new SoundEngine(() => fake.ctx)
    engine.update(frame([working('a'), working('b'), working('c')]), true)
    engine.update(frame([waiting('a', NOW), working('b'), working('c')], NOW + 1000), true)
    engine.update(frame([waiting('a', NOW), waiting('b', NOW), working('c')], NOW + 2000), true)
    expect(fake.started).toEqual([...PITCH[Cue.Wait]])
    engine.update(frame([waiting('a', NOW), waiting('b', NOW), waiting('c', NOW)], NOW + 1000 + CUE_GAP_MS), true)
    expect(fake.started).toEqual([...PITCH[Cue.Wait], ...PITCH[Cue.Wait]])
  })

  it('plays nothing at volume 0', () => {
    const fake = fakeContext()
    const engine = new SoundEngine(() => fake.ctx)
    engine.setVolume(0)
    engine.update(frame([working('a')]), true)
    engine.update(frame([waiting('a', NOW)], NOW + 1000), true)
    engine.preview()
    expect(fake.started).toEqual([])
  })

  it('closes its context when disposed', () => {
    const fake = fakeContext()
    const engine = new SoundEngine(() => fake.ctx)
    engine.preview()
    engine.dispose()
    expect(fake.close).toHaveBeenCalled()
  })
})

describe('useMissionSound', () => {
  afterEach(() => vi.useRealTimers())

  it('makes no sound while off, and while on plays from the tab until it unmounts', () => {
    vi.useFakeTimers({ now: NOW })
    const fake = fakeContext()
    const make = vi.fn(() => fake.ctx)
    const { rerender, unmount } = renderHook(({ sats, on }) => useMissionSound(sats, { on, volume: 0.5 }, make), {
      initialProps: { sats: [working('a')], on: false },
    })
    rerender({ sats: [waiting('a', NOW)], on: false })
    act(() => vi.advanceTimersByTime(2000))
    expect(make).not.toHaveBeenCalled()

    rerender({ sats: [working('a')], on: true })
    rerender({ sats: [waiting('a', NOW + 500)], on: true })
    act(() => vi.advanceTimersByTime(1000))
    expect(fake.started).toEqual([...PITCH[Cue.Wait]])

    unmount()
    expect(fake.close).toHaveBeenCalled()
  })
})

describe('the sound toggle', () => {
  afterEach(() => document.body.replaceChildren())

  it('turns sound on, then saves and previews a new volume once the slider is let go', () => {
    const onChange = vi.fn()
    const onPreview = vi.fn()
    const { rerender } = render(<SoundToggle sound={{ on: false, volume: 0.6 }} onChange={onChange} onPreview={onPreview} />)
    expect(screen.queryByRole('slider', { name: 'Sound volume' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Sound' }))
    expect(onChange).toHaveBeenLastCalledWith({ on: true, volume: 0.6 })

    rerender(<SoundToggle sound={{ on: true, volume: 0.6 }} onChange={onChange} onPreview={onPreview} />)
    const slider = screen.getByRole('slider', { name: 'Sound volume' })
    fireEvent.change(slider, { target: { value: '0.3' } })
    expect(onPreview).not.toHaveBeenCalled()
    fireEvent.pointerUp(slider)
    expect(onChange).toHaveBeenLastCalledWith({ on: true, volume: 0.3 })
    expect(onPreview).toHaveBeenCalledWith(0.3)
  })
})
