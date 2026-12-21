import { trustedComposer } from './launch'
import { createModel } from '../view/state'
import { watchCards } from './cards'
import { publishLabels } from './labels'
import { connectReader, type ProjectsApi } from './reader'
import { createRecords } from './records'

export async function createView(api: ProjectsApi, kind: 'tab' | 'action', signal: AbortSignal, fail: (message:string, reason?:'revoked') => void) {
  const revoke = () => fail('Linear access is unavailable.', 'revoked')
  const { connection, channel, reader } = await connectReader(api, revoke)
  signal.throwIfAborted()
  const sessionRef = kind === 'action' ? connection.sessionRef : undefined
  if (kind === 'action' && !sessionRef) throw new Error('Missing session.')
  const records = createRecords(channel, connection, () => fail('Changes could not be saved. Reopen the Linear tab to load the latest links.'))
  const model = createModel({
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
  const cards = watchCards(channel, connection, model, revoke)
  const labels = publishLabels(channel, model, sessionRef)
  function dispose() {
    labels.dispose()
    cards.dispose()
    records.dispose()
    model.dispose()
  }
  signal.addEventListener('abort', dispose, {once:true})
  return {
    model, sessionRef,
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
