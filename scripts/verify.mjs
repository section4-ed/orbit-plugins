// Run plugins serially. Preview suites may share a loopback port.
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

if (process.env.ORBIT_TEST_ARCHIVES) throw new Error('Unset ORBIT_TEST_ARCHIVES to test the current package')
const root = fileURLToPath(new URL('../plugins/', import.meta.url))
const [orbit, ...selected] = process.argv.slice(2)
if (!orbit) throw new Error('Usage: node scripts/verify.mjs <orbit-checkout> [plugin-folder ...]')
const host = resolve(orbit)
const plugins = new Map()
const ids = new Set()
for (const dir of readdirSync(root, { withFileTypes: true })) {
  if (!dir.isDirectory()) continue
  const cwd = join(root, dir.name)
  const { id, version, orbitApi, grants } = JSON.parse(readFileSync(join(cwd, 'manifest.json'), 'utf8'))
  if (!id || ids.has(id)) throw new Error('Missing or duplicate plugin ID in ' + dir.name)
  ids.add(id)
  plugins.set(dir.name, { cwd, tag: id + '-v' + version, orbitApi, grants })
}
if (!plugins.size) throw new Error('No plugins found')
for (const name of new Set(selected.length ? selected : plugins.keys())) {
  const plugin = plugins.get(name)
  if (!plugin) throw new Error('Unknown plugin folder: ' + name)
  const { cwd, tag, orbitApi, grants } = plugin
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
