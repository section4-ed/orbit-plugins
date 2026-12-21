import { expect, it, vi } from 'vitest'
import { connectReader } from '../../src/orbit/reader'
import { loadProject } from '../../src/data/reader'
import { issuesPage, projectId, userId, workspaceId } from '../fixtures/pages'

const signal = new AbortController().signal
const identity = { workspaceId, userId, workspaceSlug: 'sample-dock' }
it('a changed user on page two invalidates the entire read and stops later calls', async () => {
  const call = vi.fn().mockResolvedValueOnce({ identity, provider:'codex' }).mockResolvedValueOnce(issuesPage)
    .mockRejectedValueOnce(new Error('Error from Orbit: denied'))
  const revoked = vi.fn()
  const { reader } = await connectReader({ call }, revoked, signal)
  await expect(loadProject(reader, projectId, signal)).rejects.toMatchObject({ kind:'denied' })
  expect(revoked).toHaveBeenCalledOnce()
  await expect(loadProject(reader, projectId, signal)).rejects.toMatchObject({ kind:'denied' })
  expect(call.mock.calls.map(([method]) => method)).toEqual(['connect', 'read', 'read'])
  expect(call.mock.calls[2]?.[1].args.cursor).toBe(issuesPage.cursor)
})
it('requires a verified account before reads and does not forward extra fields', async () => {
  const call = vi.fn()
    .mockResolvedValueOnce({identity: {...identity, userId:''}, provider:'codex'})
    .mockResolvedValueOnce({identity, provider:'unexpected'})
    .mockResolvedValueOnce({identity})
    .mockResolvedValue({identity, provider:'claude'})
  await expect(connectReader({call}, vi.fn(), signal)).rejects.toMatchObject({kind:'denied'})
  await expect(connectReader({call}, vi.fn(), signal)).rejects.toMatchObject({kind:'denied'})
  await expect(connectReader({call}, vi.fn(), signal)).rejects.toMatchObject({kind:'denied'})
  const {reader} = await connectReader({call}, vi.fn(), signal)
  await expect(reader.read({operation:'get_user',args:{query:'me', ...{title:'private'}}}, new AbortController().signal)).rejects.toThrow()
  expect(call.mock.calls).toEqual([['connect'], ['connect'], ['connect'], ['connect']])
})

it('leaves room on the bridge when a large stack revalidates', async () => {
  let count = 0, peak = 0
  const call = vi.fn(async (method:string, _input?: unknown) => {
    if (method === 'connect') return {identity, provider:'claude'}
    peak = Math.max(peak, ++count)
    await Promise.resolve()
    --count
  })
  const {reader} = await connectReader({call}, vi.fn(), signal)
  await Promise.all(Array.from({length:36}, () => reader.read({operation:'get_workspace',args:{}}, signal)))
  expect(peak).toBe(4)
  expect(call).toHaveBeenCalledTimes(37)
})
