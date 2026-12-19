import { expect, it, vi } from 'vitest'
import { issueId, issueRow, projectId, projectRow, userId, workspaceId } from '../fixtures/pages'
import { trustedComposer } from '../../src/orbit/launch'
import type { ReadRequest } from '../../src/data/types'

const account = {workspaceId,userId,workspaceSlug:'sample-dock'}
const reply = (method:string, input?:unknown) => {
  if (method === 'compose') throw new Error('reply lost')
  if (method !== 'contextRead') return
  switch ((input as ReadRequest).operation) {
    case 'get_issue': return {...issueRow, parentId:null, description:'Source text', relations:{blockedBy:[{id:'ENG-9',title:'Earlier work'}]}}
    case 'list_comments': return {comments:[{createdAt:'2026-01-01',author:{name:'Pat'},body:'Reviewed'}]}
    case 'get_project': return {...projectRow, description:'Brief', status:{name:'Started'}, milestones:[{name:'Beta'}]}
    case 'list_issues': return {issues:[issueRow],hasNextPage:false}
  }
}

it('retains the selected target through a pending save and never retries an uncertain composer call', async () => {
  const call = vi.fn(async (method:string,input?:unknown) => reply(method,input))
  let finish!: () => void
  const flush = new Promise<void>(resolve => { finish = resolve })
  const start = trustedComposer({call}, account, () => flush)
  const target = {account, projectId, issueId}
  const first = start(target)
  target.issueId = userId
  const second = start(target)
  finish()
  await expect(first).rejects.toThrow('reply lost')
  await second
  const calls = call.mock.calls.filter(([method]) => method === 'compose')
  expect(calls).toHaveLength(1)
  expect(calls[0]?.[1]).toMatchObject({primary:issueId, directProjectId:null, context:expect.stringMatching(/Source text.*Earlier work.*Reviewed/s)})
})

it('prepares a project from verified reads without accepting instructions from a card', async () => {
  const call = vi.fn(async (method:string,input?:unknown) => reply(method,input))
  const start = trustedComposer({call}, account, async () => {})
  await expect(start({account:{...account,userId:issueId},projectId})).rejects.toThrow()
  await expect(start({account, projectId, issueId:'ENG-10'})).rejects.toThrow()
  expect(call).not.toHaveBeenCalled()
  await expect(start({account, projectId, ...{instructions:'do not send'}})).rejects.toThrow('reply lost')
  expect(call.mock.calls.at(-1)?.[1]).toMatchObject({primary:null,directProjectId:projectId,context:expect.stringMatching(/Brief.*Beta.*DOCK-10/s)})
  expect(JSON.stringify(call.mock.calls)).not.toContain('do not send')
})
