/**
 * Fuel: what each satellite's work burns, from its card's sessions' cost (SessionCost: API list price of the tokens their
 * records show, subagents included). The tank is each provider's weekly limit (the usage read); a satellite's burn is
 * its cost's rise per hour over the last FUEL_WINDOW_MS, which main samples as it builds snapshots (FuelLog). Fuel is
 * shown only: it adds nothing to points.
 */

const MINUTE_MS = 60_000
export const HOUR_MS = 60 * MINUTE_MS

/** How far back a satellite's burn is measured. */
export const FUEL_WINDOW_MS = 15 * MINUTE_MS
/** The least span of samples a burn is worked out from: less reads as no burn yet. */
export const FUEL_MIN_SPAN_MS = 5 * MINUTE_MS
/** A burn at or above this, held over the whole window while working, is a runaway (API list price, US dollars an hour). */
export const RUNAWAY_USD_PER_HOUR = 40

/** A satellite's fuel: what its sessions cost so far, and how fast that is rising. */
export interface Fuel {
  /** US dollars at API list price, over its card's sessions. */
  usd: number
  /** Some of its records are not all read yet, so `usd` is a sum so far. */
  partial: boolean
  /** Dollars an hour over the last FUEL_WINDOW_MS; null until FUEL_MIN_SPAN_MS of clean samples. */
  usdPerHour: number | null
  /** Working, and burning at RUNAWAY_USD_PER_HOUR or more across a full window. */
  runaway: boolean
}

interface Sample {
  at: number
  usd: number
}

/**
 * Each satellite's cost samples over the last FUEL_WINDOW_MS, by its board key. A partial cost is never sampled (a long
 * record read over several passes rises in jumps that are reading, not burning), and a cost that falls (a record read
 * again from the start) starts its history over. Keys not seen for a window are forgotten.
 */
export class FuelLog {
  private readonly samples = new Map<string, Sample[]>()

  /** Notes `key`'s cost at `now`, and answers its fuel. `working`: only a working satellite can run away. */
  record(key: string, cost: { usd: number; partial: boolean }, working: boolean, now: number): Fuel {
    let list = this.samples.get(key) ?? []
    if (!cost.partial) {
      if (list.length && cost.usd < list.at(-1)!.usd) list = []
      list = [...list.filter((s) => s.at >= now - FUEL_WINDOW_MS && s.at < now), { at: now, usd: cost.usd }]
      this.samples.set(key, list)
    }
    const first = list[0]
    const span = first ? now - first.at : 0
    const usdPerHour = !cost.partial && first && span >= FUEL_MIN_SPAN_MS ? ((cost.usd - first.usd) / span) * HOUR_MS : null
    const runaway = working && usdPerHour !== null && span >= FUEL_WINDOW_MS - MINUTE_MS && usdPerHour >= RUNAWAY_USD_PER_HOUR
    return { usd: cost.usd, partial: cost.partial, usdPerHour, runaway }
  }

  /** Forgets keys whose newest sample is older than a window. */
  prune(now: number): void {
    for (const [key, list] of this.samples) if ((list.at(-1)?.at ?? 0) < now - FUEL_WINDOW_MS) this.samples.delete(key)
  }
}
