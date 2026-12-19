import { ArrowLeft, ArrowUpRight, Plus } from 'lucide-react'
import type { Issue } from '../src/data/types'
import type { SessionRef, Snapshot } from '../src/links/types'
import type { Target } from '../src/view/state'

export type Destination =
  | { kind: 'conversation'; ref: SessionRef; returnKey: string }
  | { kind: 'external'; url: string }
  | { kind: 'start'; target: Target; projectName: string; issue: Pick<Issue, 'key' | 'title'> | undefined }

export function Conversation({ destination, sessions, back }: {
  destination: Destination
  sessions: Snapshot
  back: () => void
}) {
  const member = destination.kind === 'conversation'
    ? sessions.families.find(item => item.root === destination.returnKey)?.members.find(item => item.ref === destination.ref)
    : undefined
  return <main className="preview-page preview-destination">
    <button className="preview-back" onClick={back}><ArrowLeft size={16} aria-hidden/>Back</button>
    {destination.kind === 'conversation' && <div>
      <h1>{member?.title ?? 'Sample conversation'}</h1>
      {member && <p>{member.summary}</p>}
      <button className="preview-send" disabled>Send</button>
    </div>}
    {destination.kind === 'external' && <div>
      <h1><ArrowUpRight size={20} aria-hidden/>Open in Linear</h1>
      <p>Sample destination</p>
      <p className="preview-url">{destination.url}</p>
    </div>}
    {destination.kind === 'start' && <div>
      <h1><Plus size={20} aria-hidden/>New session</h1>
      <p>{destination.projectName}{destination.issue && ' · ' + destination.issue.key + ' · ' + destination.issue.title}</p>
      <button className="preview-send" disabled>Send</button>
    </div>}
  </main>
}
