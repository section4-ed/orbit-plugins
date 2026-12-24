import type { Fuel } from './fuel'

/** Where a session's satellite is: circling while it works, decaying while it waits on you, landed once it finished unseen. */
export enum SatelliteState {
  Working = 'working',
  NeedsYou = 'needs-you',
  Landed = 'landed',
}

/** What a moon is: a side session folded into the card, or a background agent one of its sessions runs. */
export enum MoonKind {
  Side = 'side',
  Subagent = 'subagent',
}

/** One moon of a satellite, drawn only. */
export interface Moon {
  key: string
  kind: MoonKind
  title: string
  state: SatelliteState.Working | SatelliteState.NeedsYou
}

/** One session family in flight, as the field draws it (satellites, from Orbit's session cards). */
export interface Satellite {
  /** The family's root reference: stable while the session is on Home. */
  key: string
  /** The reference `open` takes: Orbit's open target for the card (the session waiting on you when one does). */
  ref: string
  title: string
  provider: string
  state: SatelliteState
  /** When it entered its state, as far as its card says: its newest activity (for a wait, when it asked). */
  since: number
  /** While it waits on you: why, in Orbit's words. */
  reason?: string
  /** Working only through background jobs. */
  background: boolean
  moons: Moon[]
  /** Its live turn's latest step line, while it works in the foreground. */
  step?: string
  /** What its sessions cost so far (API list price), when known. */
  cost?: { usd: number; partial: boolean }
  /** Its burn over the last minutes, measured while the tab watched it (FuelLog). */
  fuel?: Fuel
}
