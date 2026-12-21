import { Volume2, VolumeX } from 'lucide-react'
import { useState } from 'react'
import styles from './Hud.module.css'

/** Mission Control's sound setting: whether it plays (off until you turn it on) and how loud, 0 to 1. */
export interface SoundSetting {
  on: boolean
  volume: number
}

export interface SoundToggleProps {
  sound: SoundSetting
  onChange(sound: SoundSetting): void
  /** Plays the ping at `volume`, once you let go of the slider. */
  onPreview(volume: number): void
}

/**
 * The HUD's speaker: a button that turns the sound on and off, and while it is on a small volume slider beside it.
 * Letting go of the slider saves the volume and plays the ping at it.
 */
export function SoundToggle({ sound, onChange, onPreview }: SoundToggleProps) {
  // The slider's position while dragging: saved and previewed once, on release, not on every step.
  const [dragging, setDragging] = useState<number | null>(null)
  const shown = dragging ?? sound.volume
  const settle = () => {
    if (dragging === null) return
    onChange({ ...sound, volume: dragging })
    onPreview(dragging)
    setDragging(null)
  }
  return (
    <div className={styles.sound}>
      {sound.on && (
        <input
          type="range"
          className={styles.volume}
          aria-label="Sound volume"
          min={0}
          max={1}
          step={0.05}
          value={shown}
          aria-valuetext={`${Math.round(shown * 100)}%`}
          onChange={(e) => setDragging(Number(e.currentTarget.value))}
          onPointerUp={settle}
          onKeyUp={settle}
          onBlur={settle}
        />
      )}
      <button
        type="button"
        className="ghost"
        title={sound.on ? 'Turn sound off' : 'Turn sound on'}
        aria-label="Sound"
        aria-pressed={sound.on}
        onClick={() => onChange({ ...sound, on: !sound.on })}
      >
        {sound.on ? <Volume2 aria-hidden /> : <VolumeX aria-hidden />}
      </button>
    </div>
  )
}
