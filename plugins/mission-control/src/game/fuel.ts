/**
 * Fuel: what each satellite's work burns, from its card's sessions' cost (SessionCost: API list price of the tokens their
 * records show, subagents included). The tank is each provider's weekly limit (the usage read); a satellite's burn is
 * its cost's rise per hour over the last FUEL_WINDOW_MS, which the view samples each second while it shows (FuelLog). Fuel
 * is shown only: it adds nothing to points.
 */

const MINUTE_MS = 60_000
export const HOUR_MS = 60 * MINUTE_MS

/** How far back a satellite's burn is measured. */
export const FUEL_WINDOW_MS = 15 * MINUTE_MS
/** The least span of samples a burn is worked out from: less reads as no burn yet. */
export const FUEL_MIN_SPAN_MS = 5 * MINUTE_MS
/** A burn at or above this, held over the whole window while working, is a runaway (API list price, US dollars an hour). */
export const RUNAWAY_USD_PER_HOUR = 40

/** A satellite's fuel: how fast what its sessions cost is rising. */
export interface Fuel {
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
 * Each satellite's cost history over the last FUEL_WINDOW_MS, by its board key: a sample only where the cost changed,
 * since between two samples it held still. A partial cost is never sampled (a long record read over several passes
 * rises in jumps that are reading, not burning), and a cost that falls (a record read again from the start) starts its
 * history over. Keys not seen for a window are forgotten.
 */
export class FuelLog {
  private readonly logs = new Map<string, { samples: Sample[]; seen: number }>()

  /** Notes `key`'s cost at `now`, and answers its fuel. `working`: only a working satellite can run away. */
  record(key: string, cost: { usd: number; partial: boolean }, working: boolean, now: number): Fuel {
    const log = this.logs.get(key) ?? { samples: [], seen: now }
    this.logs.set(key, log)
    log.seen = now
    if (cost.partial) return { usdPerHour: null, runaway: false }
    const list = log.samples
    if (list.length && cost.usd < list.at(-1)!.usd) list.length = 0
    if (list.at(-1)?.usd !== cost.usd) list.push({ at: now, usd: cost.usd })
    // The cost at the window's start is the newest sample at or before it, so older ones go.
    const from = now - FUEL_WINDOW_MS
    while (list.length > 1 && list[1]!.at <= from) list.shift()
    const start = Math.max(list[0]!.at, from)
    const span = now - start
    const usdPerHour = span >= FUEL_MIN_SPAN_MS ? ((cost.usd - list[0]!.usd) / span) * HOUR_MS : null
    const runaway = working && usdPerHour !== null && span >= FUEL_WINDOW_MS - MINUTE_MS && usdPerHour >= RUNAWAY_USD_PER_HOUR
    return { usdPerHour, runaway }
  }

  /** Forgets keys not recorded for a window. */
  prune(now: number): void {
    for (const [key, log] of this.logs) if (log.seen < now - FUEL_WINDOW_MS) this.logs.delete(key)
  }
}
