import { readFileSync } from 'node:fs'

export const requiredChecks = [
  'githubInstall', 'pluginOnlyUpdate', 'layout', 'navigation', 'liveReads', 'identitySwitch',
  'cleanProfile', 'emptyStack', 'migration', 'homeReferences', 'waitingChildReturn', 'liveActivity',
  'reviewedLaunch', 'receiptRecovery', 'correction', 'lateDenial', 'disable', 'reenable', 'rollback',
  'retention', 'erasure', 'nativeBadges', 'housekeeping', 'shifts', 'conversations',
] as const

type AcceptanceReport = {
  version: string
  archiveDigest: string
  executableBefore: string
  executableAfter: string
  checks: Record<string, unknown>
}
function valid(input: unknown): input is AcceptanceReport {
  if (!input || typeof input !== 'object') return false
  const item = input as AcceptanceReport
  const digest = (value: string) => typeof value === 'string' && /^[\da-f]{64}$/.test(value)
  return typeof item.version === 'string' && /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(item.version)
    && digest(item.archiveDigest) && digest(item.executableBefore) && item.executableBefore === item.executableAfter
    && !!item.checks && typeof item.checks === 'object' && !Array.isArray(item.checks)
    && requiredChecks.every(name => Object.hasOwn(item.checks, name) && item.checks[name] === 'passed')
    && Object.values(item.checks).every(status => status === 'passed')
}

export function checkReleases(first: unknown, second: unknown) {
  if (!valid(first) || !valid(second) || first.executableBefore !== second.executableBefore
    || first.archiveDigest === second.archiveDigest) return false
  const previous = first.version.split('.').map(BigInt)
  const next = second.version.split('.').map(BigInt)
  const change = previous.findIndex((value, i) => value !== next[i])
  return change >= 0 && previous[change]! < next[change]!
}

if (import.meta.main) {
  const [first, second] = process.argv.slice(2).map(file => JSON.parse(readFileSync(file, 'utf8')) as unknown)
  if (!checkReleases(first, second)) throw new Error('Hold cutover. Incomplete or inconsistent release evidence.')
  console.log('Verified two release reports on one unchanged executable.')
}
