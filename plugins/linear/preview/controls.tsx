import { useEffect, useId, useRef, useState } from 'react'
import { ChevronDown, FlaskConical, RotateCcw, UserRound } from 'lucide-react'

const activity = { working: 'Working', waiting: 'Needs you', idle: 'Idle' }
const scenarios = {
  move: 'Move ENG-10 and fail its page',
  insert: 'Insert a delayed issue',
  deny: 'Simulate access loss',
  account: 'Switch account',
  reset: 'Reset sample data',
}
export type SampleEvent = keyof typeof activity | keyof typeof scenarios

export function Controls({ account, onEvent }: { account: string, onEvent: (event: SampleEvent) => void }) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const id = useId()
  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])
  const close = () => {
    setOpen(false)
    button.current?.focus()
  }
  function action(key: SampleEvent, label: string) {
    return <button type="button" key={key} onClick={() => { close(); onEvent(key) }}>
      {key === 'account' && <UserRound aria-hidden size={15} />}
      {key === 'reset' && <RotateCcw aria-hidden size={15} />}
      {label}
    </button>
  }
  return <div className="sample" ref={root} onKeyDown={e => {
    if (e.key === 'Escape' && open) { e.stopPropagation(); close() }
  }} onBlur={e => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setOpen(false) }}>
    <button className="sample-toggle" ref={button} type="button" aria-expanded={open}
      aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}>
      <FlaskConical aria-hidden size={14} />Sample data<ChevronDown aria-hidden size={13} />
    </button>
    {open && <div id={id} className="sample-panel" role="group" aria-label="Sample controls">
      <p><strong>{account}</strong><br/>Local preview. No messages are sent.</p>
      <fieldset>
        <legend>Mobile onboarding</legend>
        <div>{(Object.keys(activity) as (keyof typeof activity)[]).map(k => action(k, activity[k]))}</div>
      </fieldset>
      {(Object.keys(scenarios) as (keyof typeof scenarios)[]).map(k => action(k, scenarios[k]))}
    </div>}
  </div>
}
