import { execFileSync } from 'node:child_process'
import { expect, test } from '@playwright/test'
import manifest from '../../manifest.json' with { type: 'json' }
import { familyOf, SAMPLE } from '../../preview/fixtures'

// A tab is the window's width; below 720px the list gives the field its room.
test.use({ viewport: { width: 1400, height: 820 } })

test('runs the API 0.0.2 archive under the guest CSP using only a synthetic Orbit bridge', async ({ page }) => {
  const archive = 'dist/orbit-plugin.zip'
  const unzip = (name: string) => execFileSync('unzip', ['-p', archive, name], { encoding: 'utf8', maxBuffer: 2097152 })
  const packaged = JSON.parse(unzip('manifest.json'))
  expect(packaged.version).toBe(manifest.version)
  expect(packaged.orbitApi).toBe('0.0.2')
  expect(packaged.contributes.tabs).toEqual(manifest.contributes.tabs)
  const code = unzip('view.js')
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  const now = Date.now()
  const identity = { workspaceId: '00000000-0000-4000-8000-000000000001', userId: '00000000-0000-4000-8000-000000000002', workspaceSlug: 'sample' }
  const sessions = { identity, revision: 1, families: SAMPLE.map((f) => familyOf(f, now, now)) }
  let revision = 0
  const calls: [string, unknown][] = []
  await page.exposeFunction('call', (method: string, input: unknown) => {
    calls.push([method, input])
    switch (method) {
      case 'connect':
        return { identity, sessions, book: { entries: {} }, revision, provider: 'claude', capabilities: [] }
      case 'snapshot':
        return sessions
      case 'save':
        return ++revision
      default:
        return undefined
    }
  })
  await page.addInitScript(() => {
    const host = window as unknown as Window & { call(method: string, input?: unknown): Promise<unknown> }
    const value: Window['orbitPlugin'] = {
      projects: { call: host.call },
      extensions: { async setLabels() {} },
      views: {
        onOpen(open) {
          open({ kind: 'tab', theme: { mode: 'dark' } })
          return () => {}
        },
      },
    }
    Object.defineProperty(window, 'orbitPlugin', { value })
  })
  const url = 'http://127.0.0.1:4177/'
  await page.route('**/*', (route) => {
    if (route.request().url() === url)
      return route.fulfill({
        contentType: 'text/html; charset=utf-8',
        headers: { 'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'none'" },
        body: '<!doctype html><html><body><script src="/entry.js"></script></body></html>',
      })
    if (route.request().url() === url + 'entry.js') return route.fulfill({ body: code, contentType: 'text/javascript; charset=utf-8' })
    errors.push('Unexpected request')
    return route.abort()
  })
  await page.goto(url)
  const list = page.getByRole('region', { name: 'In flight' })
  await expect(list).toBeVisible()
  await expect(list.getByRole('listitem')).toHaveCount(SAMPLE.length)
  await expect(page.getByRole('group', { name: 'In the air' })).toContainText('x1.4')

  await list.getByRole('button', { name: 'Write the release notes', exact: true }).click()
  await expect.poll(() => calls.filter(([method]) => method === 'open')).toEqual([['open', { ref: 'notes' }]])
  // The page never reads Linear: the connector is only there so Orbit shares the cards.
  expect(calls.some(([method]) => method === 'read' || method === 'contextRead')).toBe(false)
  expect(errors).toEqual([])
})
