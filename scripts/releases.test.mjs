import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { discover, plan, pluginChanged, stamp } from './releases.mjs'

const plugins = new Map([
  ['notes', { id: 'notes', version: '1.0.0' }],
  ['tasks', { id: 'tasks-view', version: '0.3.0' }],
])
const published = ['notes-v1.0.9', 'tasks-view-v0.3.0', 'notes-v1.0.10', 'notes-v3.0.0-beta', 'notes-v2-v6.0.0']

test('a first plugin gets its own manifest version, even beside an existing plugin', () => {
  const jobs = plan(plugins, ['notes-v1.0.0'], new Set(), () => false)
  assert.deepEqual(jobs, [{ folder: 'tasks', tag: 'tasks-view-v0.3.0', version: '0.3.0', due: true }])
})

test('ticks skip unchanged plugins, dry runs can check them without publishing', () => {
  assert.deepEqual(plan(plugins, published, new Set(), () => false), [])
  const jobs = plan(plugins, published, new Set(), () => false, true)
  assert.deepEqual(jobs.map(job => job.due), [false, false])
})

test('each ID advances numerically from its last stable release, skipping occupied tags', () => {
  const compared = []
  const jobs = plan(plugins, published, new Set(['notes-v1.0.11']), (tag, name) => {
    compared.push(tag)
    return name === 'notes'
  })
  assert.deepEqual(compared, ['notes-v1.0.10', 'tasks-view-v0.3.0'])
  assert.deepEqual(jobs.map(job => job.tag), ['notes-v1.0.12'])
})

test('an explicit higher version wins and several plugins can release at once', () => {
  const updated = new Map(plugins).set('tasks', { id: 'tasks-view', version: '2.0.0' })
  assert.deepEqual(plan(updated, published, new Set(), () => true).map(job => job.tag),
    ['notes-v1.0.11', 'tasks-view-v2.0.0'])
})

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'plugin-release-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const root = join(cwd, 'plugins')
  const add = (name, manifest, version = manifest.version) => {
    const dir = join(root, name)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest))
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ version, private: true }))
  }
  for (const [name, manifest] of plugins) add(name, manifest)
  return { cwd, root, add }
}

test('discovery rejects duplicate identities, unsafe paths and version mismatches', t => {
  const { root, add } = fixture(t)
  add('copy', plugins.get('notes'))
  assert.throws(() => discover(root), /duplicate/)
  add('copy', { id: 'copy', version: '1.2.3' }, '1.2.2')
  assert.throws(() => discover(root), /matching stable/)
  add('copy', { id: 'copy', version: '1.2.3-beta' })
  assert.throws(() => discover(root), /matching stable/)
  add('copy', { id: 'copy', version: '1.2.3' })
  add('-option', { id: 'test', version: '1.0.0' })
  assert.throws(() => discover(root), /Unsafe/)
})

test('stamping changes just the chosen pair and preserves package fields', t => {
  const { root } = fixture(t)
  const notes = discover(root).get('notes')
  assert.throws(() => stamp(notes, '1.0'), /stable version/)
  stamp(notes, '1.0.1')
  assert.deepEqual(JSON.parse(readFileSync(join(notes.cwd, 'package.json'))), { version: '1.0.1', private: true })
  assert.deepEqual([...discover(root).values()].map(p => p.version), ['1.0.1', '0.3.0'])
})

test('a delayed tick sees earlier changes and packaged images but ignores Markdown and siblings', t => {
  const { cwd } = fixture(t)
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid',
    '-c', 'commit.gpgsign=false', ...args], { cwd })
  function commit() {
    git('add', '.')
    git('commit', '-qm', 'fixture')
  }
  git('init', '-q')
  commit()
  git('tag', 'notes-v1.0.0')
  writeFileSync(join(cwd, 'plugins/notes/README.md'), 'Read me')
  writeFileSync(join(cwd, 'plugins/tasks/view.js'), 'void 0')
  commit()
  assert.equal(pluginChanged('notes-v1.0.0', 'notes', cwd), false)
  writeFileSync(join(cwd, 'plugins/notes/preview.png'), 'fixture')
  commit()
  writeFileSync(join(cwd, 'README.md'), 'A later push')
  commit()
  assert.equal(pluginChanged('notes-v1.0.0', 'notes', cwd), true)
})

test('an interrupted draft with no Git tag reserves its version without becoming the baseline', () => {
  const jobs = plan(plugins, published, new Set(), () => true, false, ['notes-v1.0.11', 'tasks-view-v0.3.1'])
  assert.deepEqual(jobs.map(job => job.tag), ['notes-v1.0.12', 'tasks-view-v0.3.2'])
})
