import { expect, it } from 'vitest'
import { checkReleases, requiredChecks } from '../scripts/check-releases'

it('a skipped check, identical build or changed Orbit binary cannot pass the upgrade', () => {
  const checks = Object.fromEntries(requiredChecks.map(name => [name, 'passed']))
  const executable = 'a'.repeat(64)
  const first = {version:'1.0.0', archiveDigest:'b'.repeat(64), executableBefore:executable, executableAfter:executable, checks}
  const second = {...first, version:'1.1.0', archiveDigest:'c'.repeat(64)}
  expect(checkReleases(first,second)).toBe(true)
  for (const incomplete of [
    {...second, executableAfter:'f'.repeat(64)},
    {...second, executableBefore:'e'.repeat(64), executableAfter:'e'.repeat(64)},
    {...second, archiveDigest:first.archiveDigest},
    {...second, version:'0.9.8'},
    {...second, checks:{...checks,migration:'skipped'}},
    {...second, checks:{...checks,homeReferences:'text'}},
    {...second, checks:{...checks,rollback:'failed'}},
    {...second, checks:{...checks,githubInstall:'blocked'}},
    {...second, checks:{}}, null,
  ]) expect(checkReleases(first,incomplete)).toBe(false)
})
