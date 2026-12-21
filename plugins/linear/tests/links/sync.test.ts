import { expect, it, vi } from 'vitest'
import { sampleIdentity as identity, switchedIdentity } from '../../preview/fixtures'
import { sampleSessions } from '../../preview/sessions'
import { defaults } from '../../src/view/preferences'
import { createRecords } from '../../src/orbit/records'
import { reconcile } from '../../src/orbit/sync'

const sessions = sampleSessions(identity)
const family = sessions.families.find(item => item.origin)!
const unlink = { primary:null, directProjectId:null, related:[], order:0, revision:2, source:'manual' as const }
const book = { identity, entries: { [family.root]: unlink } }
const initial = { identity, sessions, book, revision:7 }

it('preserves an explicit unlink after a disabled-period merge and discards stale saves', async () => {
  const merged = reconcile(identity, sessions, book)
  expect(merged.entries[family.root]).toEqual(unlink)
  expect(() => reconcile(switchedIdentity, sessions, book)).toThrow()
  const call = vi.fn().mockRejectedValue(Object.assign(new Error(), {code:'conflict'}))
  const failed = vi.fn()
  const records = createRecords({call}, initial, failed)
  records.saveBook(merged)
  await expect(records.flush()).rejects.toMatchObject({code:'conflict'})
  records.preferences.write(defaults([]))
  expect(call).toHaveBeenCalledOnce()
  expect(failed).toHaveBeenCalledOnce()
})

it('serializes compare-and-swap writes and coalesces scroll changes', async () => {
  const call = vi.fn().mockResolvedValueOnce(8).mockResolvedValueOnce(9)
  const records = createRecords({call}, initial, vi.fn())
  records.preferences.write(defaults([]))
  const anchor = { projectId:'test', offset:0, top:50 }
  records.preferences.writeAnchor({...anchor, top:30})
  records.preferences.writeAnchor(anchor)
  await records.flush()
  const writes = call.mock.calls.map(([, body]) => body)
  expect(writes.length).toBeLessThanOrEqual(2)
  expect(writes.map(value => value.revision)).toEqual(writes.map((_, i) => i + 7))
  expect(writes.at(-1)).toMatchObject({preferences: {pins:[]}, anchor})
})
