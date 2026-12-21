import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { expect, it } from 'vitest'
import connector from '../profiles/provider-reads.json'
import manifest from '../manifest.json'

it('builds a browser-only archive without private modules, sample data or remote assets', () => {
  execFileSync(process.execPath, ['scripts/package.mjs'])
  const archive = 'dist/orbit-plugin.zip'
  const unzip = (...args: string[]) => execFileSync('unzip', args, {encoding:'utf8', maxBuffer:3 * 1024 * 1024})
  expect(unzip('-Z1', archive).trim().split('\n')).toEqual(['manifest.json','view.js','orbit-details.json','preview.png'])
  expect(unzip('-p', archive, 'orbit-details.json')).toEqual(readFileSync('orbit-details.json', 'utf8'))
  expect(execFileSync('unzip', ['-p', archive, 'preview.png'])).toEqual(readFileSync('docs/projects-dark.png'))
  expect(JSON.parse(unzip('-p',archive,'manifest.json'))).toEqual({...manifest, connector})
  const source = unzip('-p', archive, 'view.js')
  expect(source).toContain('orbitPlugin')
  expect(source).toContain('.projects-monitor')
  expect(source).toContain('Copyright (c) 2026 Chad Upton')
  expect(source).not.toMatch(/Sample data|orbit-sample|\/Users\/|node:fs|ipcRenderer|\bfetch\(|XMLHttpRequest|https?:\/\/[^\s"']+\.css/)
  expect(Buffer.byteLength(source)).toBeLessThan(2 * 1024 * 1024)
}, 30_000)
