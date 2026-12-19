import { withLaunchLinks } from '../links/book'
import { sameIdentity, type LinkBook, type Snapshot } from '../links/types'
import type { Identity } from '../data/types'

// Orbit resolves private aliases before returning these canonical family roots.
// Receipts may arrive after the user has moved or unlinked a conversation.
export function reconcile(identity: Identity, sessions: Snapshot, book: LinkBook): LinkBook {
  if ((sessions.identity && !sameIdentity(sessions.identity, identity))
    || (book.identity && !sameIdentity(book.identity, identity))) {
    throw new Error('The connected Linear account changed.')
  }
  return withLaunchLinks(sessions, { ...book, identity })
}
