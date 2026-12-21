import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const stable = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/
const valid = version => typeof version === 'string' && stable.test(version) &&
  version.split('.').every(part => Number.isSafeInteger(Number(part)))
const read = path => JSON.parse(readFileSync(path, 'utf8'))

export function discover(root) {
  const plugins = new Map()
  const ids = new Set()
  for (const dir of readdirSync(root, { withFileTypes: true })) {
    if (!dir.isDirectory()) continue
    const cwd = join(root, dir.name)
    const { id, version, orbitApi, grants } = read(join(cwd, 'manifest.json'))
    if (!/^[a-z0-9][a-z0-9_-]*$/.test(dir.name)) throw new Error('Unsafe plugin folder: ' + dir.name)
    if (typeof id !== 'string' || id.length > 64 || !/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(id) || ids.has(id)) {
      throw new Error('Invalid or duplicate plugin ID in ' + dir.name)
    }
    if (!valid(version) || read(join(cwd, 'package.json')).version !== version) {
      throw new Error('Expected matching stable package and manifest versions in ' + dir.name)
    }
    ids.add(id)
    plugins.set(dir.name, { cwd, id, version, orbitApi, grants })
  }
  if (!plugins.size) throw new Error('No plugins found')
  return plugins
}

function compare(a, b) {
  const left = a.split('.').map(Number)
  const right = b.split('.').map(Number)
  return left[0] - right[0] || left[1] - right[1] || left[2] - right[2]
}

function patch(version) {
  const [major, minor, last] = version.split('.')
  const next = [major, minor, Number(last) + 1].join('.')
  if (!valid(next)) throw new Error('Patch version overflow')
  return next
}

// Compare with the last successful release of this ID, never just the previous push.
// This also catches changes that landed while an earlier build was running or failed.
export function plan(plugins, published, tags, changed, checkAll, reserved = []) {
  // Drafts can outlive interrupted uploads without creating a Git tag. Leave them
  // intact for inspection. A new tick must be able to move on to a free version.
  const occupied = new Set([...tags, ...reserved])
  const jobs = []
  for (const [folder, { id, version }] of plugins) {
    const prefix = id + '-v'
    const latest = published.filter(tag => tag.startsWith(prefix))
      .map(tag => tag.slice(prefix.length)).filter(valid).sort(compare).at(-1)
    const due = !latest || changed(prefix + latest, folder)
    if (!due && !checkAll) continue
    let next = latest && compare(version, latest) <= 0 ? patch(latest) : version
    while (occupied.has(prefix + next)) next = patch(next)
    jobs.push({ folder, tag: prefix + next, version: next, due })
  }
  return jobs
}

export function stamp(plugin, version) {
  if (!plugin || !valid(version)) throw new Error('Expected a known plugin and stable version')
  for (const file of ['manifest.json', 'package.json']) {
    const path = join(plugin.cwd, file)
    writeFileSync(path, JSON.stringify({ ...read(path), version }, null, 2) + '\n')
  }
}

export function pluginChanged(tag, folder, cwd = '.') {
  return execFileSync('git', ['diff', '--name-only', 'refs/tags/' + tag, 'HEAD', '--',
    'plugins/' + folder + '/', ':(exclude,icase)**/*.md'], { cwd }).length > 0
}

if (import.meta.main) {
  const plugins = discover('plugins')
  const [command, folder, version] = process.argv.slice(2)
  if (command === 'stamp') {
    stamp(plugins.get(folder), version)
  } else if (command === 'plan') {
    const lines = (cmd, args) => execFileSync(cmd, args, { encoding: 'utf8' }).trim().split('\n').filter(Boolean)
    const releases = lines('gh', ['api', '--paginate', 'repos/{owner}/{repo}/releases?per_page=100',
      '--jq', '.[] | {tag: .tag_name, reserved: (.draft or .prerelease)} | @json']).map(line => JSON.parse(line))
    const published = releases.filter(r => !r.reserved).map(r => r.tag)
    const reserved = releases.filter(r => r.reserved).map(r => r.tag)
    const tags = new Set(lines('git', ['tag', '--list']))
    console.log(JSON.stringify(plan(plugins, published, tags, pluginChanged, process.argv.includes('--all'), reserved)))
  } else {
    throw new Error('Use plan [--all] or stamp <folder> <version>')
  }
}
