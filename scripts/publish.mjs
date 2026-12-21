import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

// Only this job has write access. Treat the ZIP as opaque bytes, including on retries.
export async function publish({ tag, commit, digest, bytes }, api) {
  assert.match(tag, /^[a-z][a-z0-9-]*-v\d+\.\d+\.\d+$/)
  assert.match(commit, /^[a-f0-9]{40}$/)
  assert.equal('sha256:' + createHash('sha256').update(bytes).digest('hex'), digest)
  const name = 'orbit-plugin.zip'
  async function checkTag() {
    const refs = await api('GET', '/git/matching-refs/tags/' + tag)
    const ref = refs.find(item => item.ref === 'refs/tags/' + tag)
    if (ref) assert.equal(ref.object.sha, commit, 'Tag does not point to the verified commit')
    return Boolean(ref)
  }
  function checkAsset(release) {
    assert.equal(release.prerelease, false)
    assert.equal(release.assets.length, 1)
    const [asset] = release.assets
    assert.equal(asset.name, name)
    assert.equal(asset.state, 'uploaded')
    assert.equal(asset.digest, digest)
  }

  let release
  // The releases-by-tag endpoint omits drafts, including interrupted uploads.
  for (let page = 1; !release; page++) {
    const releases = await api('GET', '/releases?per_page=100&page=' + page)
    release = releases.find(item => item.tag_name === tag)
    if (releases.length < 100) break
  }
  const exists = await checkTag()
  if (!release) {
    assert(!exists, 'Tag already exists without a release')
    release = await api('POST', '/releases', {
      tag_name: tag, target_commitish: commit, name: tag, draft: true,
      body: 'In Orbit, open Settings → Plugins to review the release and requested access.',
    })
  }
  if (release.draft) {
    assert.equal(release.target_commitish, commit, 'Draft targets another commit')
    const path = '/releases/' + release.id
    if (!release.assets.length) {
      await api('POST', path + '/assets?name=' + name, bytes)
      release = await api('GET', path)
    }
    checkAsset(release)
    // Create the exact ref before publishing. A conflicting ref fails closed.
    if (!exists) await api('POST', '/git/refs', { ref: 'refs/tags/' + tag, sha: commit })
    release = await api('PATCH', path, { draft: false })
  }
  assert.equal(release.tag_name, tag)
  assert.equal(release.draft, false)
  checkAsset(release)
  assert(await checkTag(), 'Missing release tag')
  return release.html_url
}

if (import.meta.main) {
  const { GITHUB_REPOSITORY, GH_TOKEN, TAG, COMMIT, DIGEST } = process.env
  const bytes = readFileSync('orbit-plugin.zip')
  const url = await publish({ tag: TAG, commit: COMMIT, digest: DIGEST, bytes }, async (method, path, data) => {
    const upload = Buffer.isBuffer(data)
    const origin = upload ? 'https://uploads.github.com' : 'https://api.github.com'
    const response = await fetch(origin + '/repos/' + GITHUB_REPOSITORY + path, {
      method, redirect: 'error',
      headers: { Authorization: 'Bearer ' + GH_TOKEN, 'Content-Type': upload ? 'application/zip' : 'application/json' },
      body: upload ? data : JSON.stringify(data),
    })
    if (!response.ok) throw new Error(method + ' ' + path + ' returned ' + response.status)
    return response.json()
  })
  console.log(url)
}
