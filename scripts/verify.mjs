// Run plugins serially. Preview suites may share a loopback port.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { discover } from './releases.mjs'

if (process.env.ORBIT_TEST_ARCHIVES) throw new Error('Unset ORBIT_TEST_ARCHIVES to test the current package')
const root = fileURLToPath(new URL('../plugins/', import.meta.url))
const [orbit, ...selected] = process.argv.slice(2)
if (!orbit) throw new Error('Usage: node scripts/verify.mjs <orbit-checkout> [plugin-folder ...]')
const host = resolve(orbit)
const plugins = discover(root)
for (const name of new Set(selected.length ? selected : plugins.keys())) {
  const plugin = plugins.get(name)
  if (!plugin) throw new Error('Unknown plugin folder: ' + name)
  const { cwd, id, version, orbitApi, grants } = plugin
  const tag = id + '-v' + version
  console.log('Checking', tag)
  if (grants) {
    if (!/^\d+\.\d+\.\d+$/.test(orbitApi)) throw new Error('Pin an exact Orbit API version')
    const sdk = 'orbit-projects-v' + orbitApi + '.d.ts'
    if (!readFileSync(join(host, 'examples', sdk)).equals(readFileSync(join(cwd, 'sdk', sdk)))) {
      throw new Error('Guest declarations differ from Orbit. Review the API and update the pin.')
    }
  }
  for (const task of ['typecheck', 'test', 'test:preview', 'package:plugin', 'test:archive']) {
    execFileSync('pnpm', ['run', task], { cwd, stdio: 'inherit' })
  }
  execFileSync(process.execPath, ['--run', 'plugin:check', '--', join(cwd, 'dist/orbit-plugin.zip'), tag],
    { cwd: host, stdio: 'inherit' })
}
