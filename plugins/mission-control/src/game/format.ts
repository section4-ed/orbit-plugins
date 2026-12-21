const USD = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** Dollars as a card shows them: "$4.12", "<$0.01" for any positive amount under a cent, "$0.00" for none. */
export function formatUsd(usd: number): string {
  if (usd > 0 && usd < 0.01) return '<$0.01'
  return USD.format(usd)
}

/** "1 session", "2 sessions". */
export const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

const TIME = new Intl.DateTimeFormat([], { hour: 'numeric', minute: '2-digit' })
const DATE = new Intl.DateTimeFormat([], { month: 'short', day: 'numeric' })

/** A time of day as Orbit shows it: "9:05 AM". */
export const formatTime = (at: number): string => TIME.format(at)

/** A date, short: "Dec 10". */
export const formatDate = (at: number): string => DATE.format(at)

/** A burn rate: "$4.12/h". */
export const formatBurn = (usdPerHour: number): string => `${formatUsd(usdPerHour)}/h`
