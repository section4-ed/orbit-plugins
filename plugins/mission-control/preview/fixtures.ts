/**
 * Sample session cards for the preview, shaped as Orbit's plugin snapshot sends them (src/main/plugins/cards.ts in
 * Orbit): each family with its root, members, activity and when it was last active. Times are relative to `start`.
 */
const MINUTE = 60_000

export interface SampleFamily {
  root: string
  title: string
  provider: string
  activity: 'working' | 'waiting' | 'idle'
  /** Minutes before the preview started that it entered its state. */
  ago: number
  done?: boolean
  unread?: boolean
  background?: boolean
  waitingLabel?: string
  stepLine?: string
  /** Dollars so far, and dollars a minute while working. */
  usd?: number
  rate?: number
  sides?: { title: string; activity: 'working' | 'waiting' }[]
  agents?: number
}

export const SAMPLE: SampleFamily[] = [
  { root: 'billing', title: 'Refactor the billing webhooks', provider: 'claude', activity: 'working', ago: 4, stepLine: 'Edit src/billing/webhooks.ts', usd: 3.1, rate: 0.9, agents: 2 },
  { root: 'sweeper', title: 'Port the sweeper prompts', provider: 'codex', activity: 'working', ago: 22, background: true, usd: 1.2, rate: 0.05 },
  { root: 'migrate', title: 'Add the audit log migration', provider: 'claude', activity: 'waiting', ago: 0.5, waitingLabel: 'Approval' },
  { root: 'branch', title: 'Which branch should the hotfix go on?', provider: 'codex', activity: 'waiting', ago: 7, waitingLabel: 'Question' },
  { root: 'notes', title: 'Write the release notes', provider: 'claude', activity: 'idle', ago: 3, done: true, unread: true },
  { root: 'docs', title: 'Tidy the onboarding guide', provider: 'gemini', activity: 'waiting', ago: 240, waitingLabel: 'Question' },
  {
    root: 'search', title: 'Speed up the search index', provider: 'claude', activity: 'working', ago: 12, stepLine: 'Run pnpm test', usd: 8, rate: 0.4,
    sides: [{ title: 'Check the flaky test', activity: 'waiting' }, { title: 'Profile the query', activity: 'working' }],
  },
]

/** A family as the snapshot carries it, at `now`, from a preview started at `start`. */
export function familyOf(f: SampleFamily, start: number, now: number) {
  const since = start - f.ago * MINUTE
  const usd = f.usd === undefined ? undefined : f.usd + (f.activity === 'working' ? ((now - start) / MINUTE) * (f.rate ?? 0) : 0)
  const member = (ref: string, title: string, activity: string) => ({ ref, title, provider: f.provider, activity, jobs: [] as { name: string; kind: string }[] })
  const own = member(f.root, f.title, f.activity)
  own.jobs = Array.from({ length: f.agents ?? 0 }, (_, i) => ({ name: `Explore ${i + 1}`, kind: 'agent' }))
  return {
    root: f.root,
    openTarget: f.root,
    members: [own, ...(f.sides ?? []).map((s, i) => member(`${f.root}:side:${i}`, s.title, s.activity))],
    activity: f.activity,
    activeAt: since,
    done: f.done === true,
    unread: f.unread === true,
    background: f.background === true,
    waitingLabel: f.waitingLabel,
    stepLine: f.stepLine,
    cost: usd === undefined ? undefined : { usd, partial: false },
  }
}
