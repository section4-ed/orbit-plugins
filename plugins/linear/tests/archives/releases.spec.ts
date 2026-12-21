import { execFileSync } from 'node:child_process'
import manifest from '../../manifest.json' with { type: 'json' }
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { sampleAccount, sampleIdentity as identity, sampleIssueIds, sampleProjectIds } from '../../preview/fixtures'
import { sampleSessions, sampleSessionRefs as refs, sampleLinkBook } from '../../preview/sessions'
import { defaults } from '../../src/view/preferences'
import type { ReadRequest } from '../../src/data/types'

const base = process.env.ORBIT_TEST_ARCHIVES
// Keep the historical upgrade pair available separately from the current build.

for (const version of base ? ['1.0.0','1.1.0'] : [manifest.version]) {
  test('executes ' + version + ' under the guest CSP using only a synthetic Orbit bridge', async ({page}) => {
    const archive = base ? join(base, 'v' + version, 'orbit-plugin.zip') : 'dist/orbit-plugin.zip'
    const unzip = (name:string) => execFileSync('unzip',['-p',archive,name], {encoding:'utf8', maxBuffer:2097152})
    const packaged = JSON.parse(unzip('manifest.json'))
    expect(packaged.version).toBe(version)
    if (!base) expect(packaged.contributes.tabs).toEqual(manifest.contributes.tabs)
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
        case 'list_comments': return {comments:[], hasNextPage:false}
        case 'get_issue': return sampleAccount.issues.find(item => item.uuid === request.args.id || item.id === request.args.id)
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
        case 'contextRead': return read(input as ReadRequest)
        case 'snapshot': return sessions
        case 'save': return ++revision
        default: return undefined
      }
    })
    await page.addInitScript(() => {
      const host = window as unknown as Window & { call(method:string, input?:unknown): Promise<unknown> }
      const value: Window['orbitPlugin'] = {
        projects: {call:host.call},
        extensions: {async setLabels(labels) { await host.call('labels', {labels}) }},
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
    await expect(page.locator('.session-context').first()).toHaveCount(base && version === '1.0.0' ? 0 : 1)
    await expect(page.locator('.projects-monitor')).toHaveCSS('display','flex')
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await title.click()
    await expect.poll(() => calls.find(([method]) => method === 'open')).toEqual([
      'open', {ref:refs.waitingChild, returnKey:refs.reporting},
    ])
    await page.getByRole('button',{name:'Start session on ENG-10'}).click()
    const proposal = () => calls.find(([method]) => method === 'compose')
    if (base) {
      await expect.poll(proposal).toEqual([
        'compose', {projectId:sampleProjectIds.reporting, issueId:sampleIssueIds.migrateEndpoints},
      ])
    } else {
      await expect.poll(proposal).toEqual(['compose', {
        primary:sampleIssueIds.migrateEndpoints, directProjectId:null,
        title:expect.stringContaining('ENG-10'), context:expect.stringMatching(/Migrate endpoints[\s\S]*Parent ENG-8 · Reporting pipeline/),
      }])
      expect(calls.filter(([method]) => ['beginContext','contextRead','compose'].includes(method))
        .map(([method, input]) => method === 'contextRead' ? (input as ReadRequest).operation : method))
        .toEqual(['beginContext','get_issue','get_issue','list_comments','compose'])
    }
    expect(errors).toEqual([])
  })
}
