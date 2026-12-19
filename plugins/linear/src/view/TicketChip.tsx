import { Circle, CircleCheck, CircleDashed, CircleDot, CircleMinus, CircleX } from 'lucide-react'
import { useId, useState } from 'react'

type Reference = {
  key: string
  status?: string | null
  statusType?: string | null
  /** Validated by the account-scoped reader. Never construct this from a key. */
  url?: string | null
}
type Props = { ticket: Reference, onOpen?: (url: string) => void }

function statusMark(type: string | null | undefined) {
  switch (type) {
    case 'completed': return CircleCheck
    case 'started': return CircleDot
    case 'backlog': return CircleDashed
    case 'canceled': return CircleX
    case 'unstarted': return Circle
    default: return CircleMinus
  }
}

export function TicketChip({ ticket, onOpen }: Props) {
  const id = useId()
  const [hover, setHover] = useState(false)
  const [focus, setFocus] = useState(false)
  const { key, statusType, url } = ticket
  const status = ticket.status || 'Unknown status'
  const Mark = statusMark(statusType)
  const props = {
    className: 'ticket-chip',
    'aria-describedby': id,
    onMouseEnter: () => setHover(true),
    onMouseLeave: () => setHover(false),
    onFocus: () => setFocus(true),
    onBlur: () => setFocus(false),
  }
  const content = <>
    <Mark size={13} aria-hidden="true" data-state={statusType ?? 'unknown'} />
    <span className="ticket-key">{key}</span>
  </>
  return <span className="ticket-reference">
    {url && onOpen
      ? <button type="button" {...props} aria-label={'Open in Linear · ' + key} onClick={() => onOpen(url)}>{content}</button>
      : <span {...props} tabIndex={onOpen ? 0 : undefined}>{content}</span>}
    <span role="tooltip" id={id} hidden={!hover && !focus}>{key.length > 11 ? key + " · " + status : status}</span>
  </span>
}
