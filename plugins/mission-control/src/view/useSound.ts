import { useEffect, useRef } from 'react'
import { SoundEngine, type SoundContext, type SoundFrame } from '../game/sound'
import type { SoundSetting } from './SoundToggle'

const makeAudioContext = (): SoundContext => new AudioContext()

/**
 * Mission Control's sound while sound is on: an engine whose AudioContext is made the first time anything sounds, and
 * closed when sound is turned off or the view goes. `update` hands it the field at each of the view's ticks (which run
 * only while it shows); hiding the view pauses it, so nothing that happened unheard plays later. `preview` plays the
 * ping at `volume`.
 */
export function useMissionSound({ on, volume }: SoundSetting, visible: boolean, makeContext: () => SoundContext = makeAudioContext) {
  const level = useRef(volume)
  level.current = volume
  const engine = useRef<SoundEngine | null>(null)
  useEffect(() => {
    if (!on) return
    const sound = new SoundEngine(makeContext)
    sound.setVolume(level.current)
    engine.current = sound
    return () => {
      sound.dispose()
      engine.current = null
    }
  }, [on, makeContext])
  useEffect(() => {
    if (!visible) engine.current?.pause()
  }, [visible])
  useEffect(() => engine.current?.setVolume(volume), [volume])
  return {
    update: (frame: SoundFrame) => void engine.current?.update(frame, true),
    preview: (at: number) => {
      engine.current?.setVolume(at)
      engine.current?.preview()
    },
  }
}
