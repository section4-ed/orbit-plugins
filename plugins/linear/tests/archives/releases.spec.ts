import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { sampleAccount, sampleIdentity as identity, sampleIssueIds, sampleProjectIds } from '../../preview/fixtures'
import { sampleSessions, sampleSessionRefs as refs, sampleLinkBook } from '../../preview/sessions'
import { defaults } from '../../src/view/preferences'
import type { ReadRequest } from '../../src/data/types'

const base = process.env.ORBIT_TEST_ARCHIVES
if (!base) throw new Error('Set ORBIT_TEST_ARCHIVES to a local directory containing v1.0.0 and v1.1.0 archives.')

for (const version of ['1.0.0','1.1.0']) {
  test('executes ' + version + ' under the guest CSP using only a synthetic Orbit bridge', async ({page}) => {
    const archive = join(base, 'v' + version, 'orbit-plugin.zip')
    const unzip = (name:string) => execFileSync('unzip',['-p',archive,name], {encoding:'utf8', maxBuffer:2097152})
    expect(JSON.parse(unzip('manifest.json')).version).toBe(version)
    const code = unzip('view.js')
    const errors: string[] = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
    const sessions = sampleSessions(identity)
    const book = sampleLinkBook(identity)
    function read(request:ReadRequest) {
      switch (request.operation) {
        case 'list_projects': return {projects:sampleAccount.projects,hasNextPage:false}
        case 'list_issues': {
          const project = 'project' in request.args ? request.args.project : null
          return {issues:sampleAccount.issues.filter(item => project && item.projectId === project), hasNextPage:false}
        }
        case 'get_issue': return sampleAccount.issues.find(item => item.uuid === request.args.id)
        default: throw new Error('Unexpected read')
      }
    }
    let revision = 0
    const calls: [string, unknown][] = []
    await page.exposeFunction('call', (method:string, input:unknown) => {
      calls.push([method,input])
      switch (method) {
        case 'connect': return {identity,sessions,book,revision,preferences:defaults([sampleProjectIds.reporting])}
        case 'read': return read(input as ReadRequest)
        case 'snapshot': return sessions
        case 'save': return ++revision
        default: return undefined
      }
    })
    await page.addInitScript(() => {
      const host = window as unknown as Window & { call(method:string, input?:unknown): Promise<unknown> }
      const value: Window['orbitPlugin'] = {
        projects: {call:host.call},
        views: {onOpen(open) { open({kind:'tab', theme:{mode:'dark'}}); return () => {} }},
      }
      Object.defineProperty(window, 'orbitPlugin', {value})
    })
    const url = 'http://127.0.0.1:4174/'
    await page.route('**/*', route => {
      if (route.request().url() === url) return route.fulfill({
        contentType:'text/html; charset=utf-8',
        headers:{'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'none'"},
        body:'<!doctype html><html><body><script src="/entry.js"></script></body></html>',
      })
      if (route.request().url() === url + 'entry.js') return route.fulfill({body:code, contentType:'text/javascript; charset=utf-8'})
      errors.push('Unexpected request')
      return route.abort()
    })
    await page.goto(url)
    await expect(page.getByRole('heading',{name:'Projects'})).toBeVisible()
    await expect(page.getByRole('button',{name:'Migrate endpoints'})).toBeVisible()
    const title = page.getByText('Review endpoint changes',{exact:true})
    await expect(title).toBeVisible()
    await expect(page.locator('.session-context').first()).toHaveCount(version === '1.1.0' ? 1 : 0)
    await expect(page.locator('.projects-monitor')).toHaveCSS('display','flex')
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await title.click()
    await expect.poll(() => calls.find(([method]) => method === 'open')).toEqual([
      'open', {ref:refs.waitingChild, returnKey:refs.reporting},
    ])
    await page.getByRole('button',{name:'Start session on ENG-10'}).click()
    await expect.poll(() => calls.find(([method]) => method === 'compose')).toEqual([
      'compose', {projectId:sampleProjectIds.reporting, issueId:sampleIssueIds.migrateEndpoints},
    ])
    expect(errors).toEqual([])
  })
}
