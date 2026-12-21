import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { publish } from './publish.mjs'

const bytes = Buffer.from('fixture')
const digest = 'sha256:' + createHash('sha256').update(bytes).digest('hex')
const commit = 'a'.repeat(40)
const tag = 'notes-v1.0.1'
const candidate = { bytes, digest, tag, commit }

function github() {
  const state = { refs: [], releases: [], writes: [], digest }
  const api = async (method, path, body) => {
    if (method !== 'GET') state.writes.push(method + ' ' + path)
    const [release] = state.releases
    if (path.startsWith('/git/matching-refs/')) return state.refs
    if (path.startsWith('/releases?')) return state.releases
    if (method === 'POST' && path === '/releases') {
      const draft = { id: 7, ...body, prerelease: false, assets: [] }
      state.releases.push(draft)
      return draft
    }
    if (path === '/releases/7/assets?name=orbit-plugin.zip') {
      assert.deepEqual(body, bytes)
      release.assets.push({ name: 'orbit-plugin.zip', state: 'uploaded', digest: state.digest })
      return {}
    }
    if (path === '/git/refs') {
      assert.equal(release.draft, true)
      state.refs.push({ ref: body.ref, object: { sha: body.sha } })
      return {}
    }
    assert.equal(path, '/releases/7')
    if (method === 'PATCH') {
      assert.equal(state.refs[0].object.sha, commit)
      Object.assign(release, body)
    }
    return release
  }
  return { state, api }
}

test('verify draft bytes before publishing, then replay without writes', async () => {
  const { state, api } = github()
  await publish(candidate, api)
  assert.equal(state.releases[0].draft, false)
  state.writes.length = 0
  await publish(candidate, api)
  assert.deepEqual(state.writes, [])
  state.refs[0].object.sha = 'b'.repeat(40)
  await assert.rejects(publish(candidate, api), /verified commit/)
  assert.deepEqual(state.writes, [])
})

test('a changed download or bad upload cannot publish', async () => {
  const { state, api } = github()
  await assert.rejects(publish({ ...candidate, bytes: Buffer.from('changed') }, api))
  assert.deepEqual(state.writes, [])
  state.digest = 'wrong'
  await assert.rejects(publish(candidate, api))
  assert.equal(state.releases[0].draft, true)
  assert.deepEqual(state.refs, [])
})

test('resume a draft only for the tested commit and never replace a conflicting asset', async () => {
  const { state, api } = github()
  const draft = { id: 7, tag_name: tag, target_commitish: 'other', draft: true, prerelease: false, assets: [] }
  state.releases.push(draft)
  await assert.rejects(publish(candidate, api), /another commit/)
  assert.deepEqual(state.writes, [])
  draft.target_commitish = commit
  await publish(candidate, api)
  assert.equal(draft.draft, false)
  draft.assets[0].digest = 'wrong'
  state.writes.length = 0
  await assert.rejects(publish(candidate, api))
  assert.deepEqual(state.writes, [])
})
