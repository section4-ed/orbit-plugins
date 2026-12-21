import { useEffect, useRef } from 'react'
import { SoundEngine, type SoundContext } from '../game/sound'
import type { Satellite } from '../game/types'
import type { SoundSetting } from './SoundToggle'

const makeAudioContext = (): SoundContext => new AudioContext()

/** How often the sound reads the field: each second, as the field's own clock ticks decay and crashes. */
const TICK_MS = 1_000

/**
 * Plays Mission Control's sound while the view is mounted and sound is on: each second it hands the engine the field as
 * it stands, audible while the view is not hidden. Turning sound off or leaving the tab closes the engine's AudioContext.
 * Answers `preview`, which plays the ping at `volume`.
 */
export function useMissionSound(satellites: readonly Satellite[], { on, volume }: SoundSetting, makeContext: () => SoundContext = makeAudioContext) {
  const latest = useRef(satellites)
  latest.current = satellites
  const level = useRef(volume)
  level.current = volume
  const engine = useRef<SoundEngine | null>(null)
  useEffect(() => {
    if (!on) return
    const sound = new SoundEngine(makeContext)
    sound.setVolume(level.current)
    engine.current = sound
    const tick = () => sound.update({ satellites: latest.current, now: Date.now() }, document.visibilityState !== 'hidden')
    tick()
    const timer = setInterval(tick, TICK_MS)
    document.addEventListener('visibilitychange', tick)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
      sound.dispose()
      engine.current = null
    }
  }, [on, makeContext])
  useEffect(() => engine.current?.setVolume(volume), [volume])
  const preview = (at: number) => {
    engine.current?.setVolume(at)
    engine.current?.preview()
  }
  return { preview }
}
