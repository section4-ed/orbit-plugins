import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFile, readFile, utimes, writeFile } from 'node:fs/promises'
import { build } from 'vite'
import manifest from '../manifest.json' with { type: 'json' }
import pkg from '../package.json' with { type: 'json' }

const sdk = await readFile('sdk/orbit-projects-v0.0.2.d.ts')
if (createHash('sha256').update(sdk).digest('hex') !== '6f3e3d5f209593aeebecf6d4fa0a77f0ca32ae576c876b57705814f2cb3577c7') {
  throw new Error('Orbit guest API declarations changed. Review the SDK pin before packaging.')
}
// API 0.0.2 grants session cards only with a connector. Mission Control reads none; see the README.
const required = ['sessions.cardData','sessions.interactive','connectors.read:provider-reads']
if (JSON.stringify(manifest.grants) !== JSON.stringify(required)) throw new Error('Check the plugin permissions')
if (manifest.version !== pkg.version || manifest.orbitApi !== '0.0.2' || manifest.view !== 'view.js') {
  throw new Error('Check manifest version and Orbit API')
}
process.env.NODE_ENV = 'production'
await build()
const license = await readFile('LICENSE', 'utf8') + '\n' + await readFile('dist/.vite/license.md', 'utf8')
const code = '/*!\n' + license.replaceAll('*/', '* /') + '\n*/\n' + await readFile('dist/view.js', 'utf8')
if (Buffer.byteLength(code) > 2 * 1024 * 1024 || /\/Users\/|process\.env|\bfetch\(|ipcRenderer|BEGIN PRIVATE KEY/.test(code)) {
  throw new Error('Unsafe or oversized guest script')
}
await writeFile('dist/view.js', code)
const connector = JSON.parse(await readFile('profiles/provider-reads.json', 'utf8'))
await writeFile('dist/manifest.json', JSON.stringify({ ...manifest, connector }))
await copyFile('orbit-details.json', 'dist/orbit-details.json')
const entries = ['manifest.json', 'view.js', 'orbit-details.json']
for (const file of entries) await utimes('dist/' + file, 946684800, 946684800)
const bytes = execFileSync('zip', ['-Xq', '-', ...entries], {cwd:'dist', env:{...process.env,TZ:'UTC'}, maxBuffer:3 * 1024 * 1024})
await writeFile('dist/orbit-plugin.zip', bytes)
console.log('dist/orbit-plugin.zip', manifest.version, createHash('sha256').update(bytes).digest('hex'))
