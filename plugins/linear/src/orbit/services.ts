import { projectCache } from '../data/cache'
import { isRecord } from '../data/parse'
import type { ConnectionChange } from '../../sdk/orbit-projects-v0.0.2'
import { trustedComposer } from './launch'
import { createModel } from '../view/state'
import { watchCards } from './cards'
import { publishLabels } from './labels'
import { connectReader, type ProjectsApi } from './reader'
import { createRecords } from './records'

export async function createView(api: ProjectsApi, kind: 'tab' | 'action', signal: AbortSignal,
  fail: (message: string, reason?: 'revoked') => void, replacing: () => void) {
  const revoke = () => fail('Linear access is unavailable.', 'revoked')
  const { connection: { viewCache, ...connection }, channel, reader, provider, canChange, canCache, canWatch } = await connectReader(api, revoke, signal)
  signal.throwIfAborted()
  const sessionRef = kind === 'action' ? connection.sessionRef : undefined
  if (kind === 'action' && !sessionRef) throw new Error('Missing session.')
  const records = createRecords(channel, connection, () => fail('Changes could not be saved. Reopen the Linear tab to load the latest links.'))
  // Keep optional cache writes off the provider queue, with at most one IPC in flight.
  let writing = Promise.resolve()
  const cache = kind === 'tab' && canCache
    ? projectCache(reader.identity, isRecord(viewCache) ? viewCache : {}, (key, value) => {
      writing = writing.then(async () => {
        if (!signal.aborted) await channel.call('cache', { key, value })
      }).catch(() => { /* Eviction or a failed write costs only the next cache hit. */ })
    }) : undefined
  const model = createModel({
    ...(cache && { cache }),
    reader, sessions: connection.sessions, ...records,
    async syncCards() { await cards.refresh() },
    async openSession(ref, returnKey) {
      await records.flush()
      await channel.call('open', {ref, returnKey})
    },
    async openExternal(url) { await channel.call('external', {url}) },
    requestStart: trustedComposer(channel, reader.identity, records.flush),
  })
  const { positions } = model.getSnapshot().monitor
  if (connection.returnKey && positions.normal?.ref === connection.returnKey) positions.focusAnchor = positions.normal
  const cards = watchCards(channel, connection, model, revoke, canWatch)
  const labels = publishLabels(channel, model, sessionRef)
  function dispose() {
    labels.dispose()
    cards.dispose()
    records.dispose()
    model.dispose()
  }
  signal.addEventListener('abort', dispose, {once:true})
  async function changeConnection(): Promise<ConnectionChange> {
    signal.throwIfAborted()
    // Keep this click synchronous when no write is outstanding. A queued save
    // must finish on the old route before Orbit can invalidate that route.
    // Another gesture can refresh the preload deadline. Keep this click's own
    // deadline too, so other input cannot extend a switch delayed by a save.
    const expires = performance.now() + 15_000
    const saving = records.pauseWrites()
    try {
      if (saving) await saving
      signal.throwIfAborted()
      if (performance.now() >= expires) throw new Error('Choose Change connection again.')
      const result = await channel.call('changeConnection')
      signal.throwIfAborted()
      if (result === 'changed') replacing()
      if (result === 'changed' || result === 'unchanged' || result === 'unavailable') return result
      throw new Error('Missing connection change confirmation.')
    } finally {
      if (!signal.aborted) records.resumeWrites()
    }
  }
  return {
    model, sessionRef, provider,
    changeConnection: kind === 'tab' && canChange ? changeConnection : undefined,
    async close() {
      try {
        await records.flush()
        await labels.flush()
        signal.throwIfAborted()
        await channel.call('close')
      } catch {
        fail('Could not return to Home. Reopen to check the saved link.')
      }
    },
  }
}
