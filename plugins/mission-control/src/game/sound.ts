import { SatelliteState, type Satellite } from './types'
import { allClear, crashAt, crashedBetween, DECAY_MS, OrbitPhase, orbitPhase, waitQueue } from './orbit'
import { isLiveWait } from './score'

/**
 * Mission Control's sound, off until you turn it on: a soft ping when a satellite starts waiting on you, a low hum that
 * rises as the soonest live wait nears its crash, a light chime when one lands, a soft thud when one crashes, and one
 * soft tone when the last live wait is answered (all clear). A
 * dormant wait makes none of them. Every sound is synthesised with the Web Audio API, quiet and short; nothing is loaded.
 *
 * The cue logic (cuesBetween, humLevel) is pure, so what plays when is tested without sound; SoundEngine turns it into
 * notes on an AudioContext it is given.
 */

/** The volume until you pick one. */
export const DEFAULT_VOLUME = 0.6

/** One discrete sound. */
export enum Cue {
  /** A satellite started waiting on you. */
  Wait = 'wait',
  /** A satellite landed. */
  Landing = 'landing',
  /** A wait hit the core. */
  Crash = 'crash',
  /** The last live wait was answered: the queue is clear. */
  AllClear = 'all-clear',
}

/** What the sound reads of the field at one moment. */
export interface SoundFrame {
  satellites: readonly Satellite[]
  /** Epoch ms. */
  now: number
}

/**
 * The cues the field's move from `before` to `after` sounds, in the order they play: a session that started waiting on
 * you (a live wait whose session was not waiting in `before`; a dormant one is silent), one that landed (not landed in
 * `before`), a wait that crashed between the two moments, and the queue clearing (allClear: its waits answered, not
 * gone dormant). Changes are read by session, not by `since`: a waiting
 * session's `since` is its newest activity, which moves while its side sessions work, and that is not a new ask. With no
 * `before` (the tab just opened) nothing is new, so nothing sounds. Each cue is listed at most once: three waits
 * arriving together are one ping.
 */
export function cuesBetween(before: SoundFrame | null, after: SoundFrame): Cue[] {
  if (!before) return []
  const keysIn = (state: SatelliteState) => new Set(before.satellites.filter((s) => s.state === state).map((s) => s.key))
  const waited = keysIn(SatelliteState.NeedsYou)
  const landed = keysIn(SatelliteState.Landed)
  const cues: Cue[] = []
  if (after.satellites.some((s) => isLiveWait(s, after.now) && !waited.has(s.key))) cues.push(Cue.Wait)
  if (after.satellites.some((s) => s.state === SatelliteState.Landed && !landed.has(s.key))) cues.push(Cue.Landing)
  if (after.now > before.now && crashedBetween(after.satellites, before.now, after.now).length > 0) cues.push(Cue.Crash)
  if (allClear(waitQueue(before.satellites, before.now).map((s) => s.key), after.satellites, after.now)) cues.push(Cue.AllClear)
  return cues
}

/** The least time between two plays of one cue: a burst of sessions changing within seconds sounds once, not as a run of notes. */
export const CUE_GAP_MS = 10_000

/** How much of a wait passes in silence before its hum starts: the hum is for its last stretch, not the whole wait. */
export const HUM_FROM = 0.6

/**
 * How loud the hum is at `now`, 0 to 1: silent until the soonest live wait still falling has used HUM_FROM of its
 * time, then rising evenly to 1 as it reaches the core. A wait that has crashed has had its thud; it hums no more.
 */
export function humLevel(satellites: readonly Satellite[], now: number): number {
  const next = waitQueue(satellites, now).find((s) => orbitPhase(s, now) === OrbitPhase.Decaying)
  if (!next) return 0
  const fallen = 1 - (crashAt(next) - now) / DECAY_MS
  return Math.min(1, Math.max(0, (fallen - HUM_FROM) / (1 - HUM_FROM)))
}

/** The parts of an AudioContext the engine uses, so a test can hand it a fake. */
export type SoundContext = Pick<AudioContext, 'currentTime' | 'destination' | 'state' | 'createOscillator' | 'createGain' | 'resume' | 'suspend' | 'close'>

/** The pitches each sound is built from, in Hz (exported so a test can tell which cue played). */
export const PITCH = {
  /** A soft ping: one sine, high and short. */
  [Cue.Wait]: [988],
  /** A light chime: two sines a fifth apart, the second a beat later. */
  [Cue.Landing]: [784, 1175],
  /** A soft thud: a low sine dropping fast. */
  [Cue.Crash]: [110],
  /** One soft tone, mid and gentle, longer than the ping. */
  [Cue.AllClear]: [659],
  /** The hum: a low sine and its octave, rising from these as the crash nears. */
  hum: [98, 196],
} as const

/** How far the hum's pitch rises at full level, as a ratio. */
const HUM_RISE = 1.5
/** The loudest any sound peaks at, before your volume: well under full scale, so nothing reads as an alarm. */
const PEAK = 0.18
/** The hum's loudest, under the cues', so it sits behind them. */
const HUM_PEAK = 0.06
/** How quickly the hum follows its level, in seconds (setTargetAtTime's time constant). */
const HUM_GLIDE = 0.8

/**
 * Plays the cues and the hum on an AudioContext made the first time anything sounds (`makeContext`), so a Mission
 * Control with sound off never makes one. `update` is called with each frame: the cues between it and the last frame
 * play (each at most once per CUE_GAP_MS), and the hum moves to its level, only while `audible`; frames while silent still move it along, so nothing that
 * happened unheard plays later in a burst. `dispose` closes the context.
 */
export class SoundEngine {
  private ctx: SoundContext | null = null
  private hum: { gain: GainNode; oscs: OscillatorNode[] } | null = null
  private last: SoundFrame | null = null
  /** When each cue last played, on the frames' clock (CUE_GAP_MS). */
  private played = new Map<Cue, number>()
  private volume = DEFAULT_VOLUME

  constructor(private readonly makeContext: () => SoundContext) {}

  setVolume(volume: number): void {
    this.volume = Math.min(1, Math.max(0, volume))
  }

  /** The cues played for `frame` (for tests and the caller's own record). */
  update(frame: SoundFrame, audible: boolean): Cue[] {
    const due = cuesBetween(this.last, frame)
    this.last = frame
    if (!audible || this.volume === 0) {
      this.setHum(0)
      return []
    }
    const cues = due.filter((cue) => frame.now - (this.played.get(cue) ?? -Infinity) >= CUE_GAP_MS)
    for (const cue of cues) {
      this.played.set(cue, frame.now)
      this.play(cue)
    }
    this.setHum(humLevel(frame.satellites, frame.now))
    return cues
  }

  /** Plays `cue` once at the current volume: what a new volume sounds like. */
  preview(cue: Cue = Cue.Wait): void {
    if (this.volume > 0) this.play(cue)
  }

  /** Goes quiet until the next update: the hum stops, the context suspends, and the next frame starts afresh (no cues for what happened meanwhile). */
  pause(): void {
    this.last = null
    this.stopHum(0)
    if (this.ctx?.state === 'running') void this.ctx.suspend().catch(() => {})
  }

  dispose(): void {
    this.hum = null
    this.last = null
    const ctx = this.ctx
    this.ctx = null
    if (ctx && ctx.state !== 'closed') void ctx.close().catch(() => {})
  }

  private context(): SoundContext {
    if (!this.ctx) this.ctx = this.makeContext()
    // A context made without a click starts suspended in a browser; Electron lets it play, and resuming is harmless.
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {})
    return this.ctx
  }

  /** One sine at `freq` from `at` (seconds on the context's clock): a quick rise to `peak`, then an even fade over `length`. */
  private note(freq: number, at: number, length: number, peak: number, dropTo?: number): void {
    const ctx = this.context()
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'sine'
    // Set outright too: until the context renders, a scheduled value leaves `.value` reading the default (440 Hz).
    osc.frequency.value = freq
    osc.frequency.setValueAtTime(freq, at)
    if (dropTo !== undefined) osc.frequency.exponentialRampToValueAtTime(dropTo, at + length)
    gain.gain.setValueAtTime(0, at)
    gain.gain.linearRampToValueAtTime(peak * this.volume, at + 0.012)
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length)
    osc.connect(gain).connect(ctx.destination)
    osc.start(at)
    osc.stop(at + length + 0.05)
  }

  private play(cue: Cue): void {
    const at = this.context().currentTime + 0.01
    if (cue === Cue.Wait) this.note(PITCH[Cue.Wait][0], at, 0.35, PEAK * 0.8)
    else if (cue === Cue.Landing) PITCH[Cue.Landing].forEach((f, i) => this.note(f, at + i * 0.11, 0.6, PEAK * 0.6))
    else if (cue === Cue.AllClear) this.note(PITCH[Cue.AllClear][0], at, 0.7, PEAK * 0.5)
    else this.note(PITCH[Cue.Crash][0], at, 0.45, PEAK, 45)
  }

  /** Stops the hum's oscillators `after` seconds from now, and forgets them. */
  private stopHum(after: number): void {
    if (!this.hum || !this.ctx) return
    const at = this.ctx.currentTime + after
    this.hum.oscs.forEach((osc) => osc.stop(at))
    this.hum = null
  }

  /** Moves the hum to `level` (0 to 1), starting its oscillators when it is heard; at 0 it fades out and stops. */
  private setHum(level: number): void {
    if (level === 0 && !this.hum) return
    const ctx = this.context()
    if (!this.hum) {
      const gain = ctx.createGain()
      gain.gain.setValueAtTime(0, ctx.currentTime)
      gain.connect(ctx.destination)
      const oscs = PITCH.hum.map((f, i) => {
        const osc = ctx.createOscillator()
        osc.type = 'sine'
        osc.frequency.setValueAtTime(f, ctx.currentTime)
        // The octave sits quieter under the root, so the hum is warm rather than buzzing.
        const voice = ctx.createGain()
        voice.gain.setValueAtTime(i === 0 ? 1 : 0.35, ctx.currentTime)
        osc.connect(voice).connect(gain)
        osc.start()
        return osc
      })
      this.hum = { gain, oscs }
    }
    const t = ctx.currentTime
    this.hum.gain.gain.setTargetAtTime(level * HUM_PEAK * this.volume, t, HUM_GLIDE)
    this.hum.oscs.forEach((osc, i) => osc.frequency.setTargetAtTime(PITCH.hum[i]! * (1 + (HUM_RISE - 1) * level), t, HUM_GLIDE))
    // Five glide constants: faded to under 1%.
    if (level === 0) this.stopHum(HUM_GLIDE * 5)
  }
}
