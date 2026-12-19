import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { LinkEditor, type EditorProps } from './LinkEditor'
import type { ProjectsModel } from './state'

export function Dialog({ title, close, children }: { title: string, close: () => void, children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const label = useId()
  useLayoutEffect(() => {
    const node = dialog.current
    if (!node) return
    const trigger = document.activeElement
    if (node.showModal) node.showModal()
    else node.open = true
    return () => {
      if (node.open) node.close?.()
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true })
    }
  }, [])
  return <dialog className="link-dialog" ref={dialog} aria-labelledby={label} onCancel={event => {
    event.preventDefault()
    close()
  }}>
    <h2 id={label}>{title}</h2>
    {children}
  </dialog>
}

export function LinkDialog({ root, model, lookupRevision, close }: {
  root: string
  model: ProjectsModel
  lookupRevision: number
  close: () => void
}) {
  const [editor, setEditor] = useState<Omit<EditorProps, 'cancel'> | null>(null)
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setEditor(null)
    setFailed(false)
    model.prepareEditor(root, controller.signal).then(value => {
      if (!controller.signal.aborted) setEditor(value)
    }, () => {
      if (!controller.signal.aborted) setFailed(true)
    })
    return () => controller.abort()
  }, [root, model, retry])
  // Both pickers restart active searches when the lookup callback changes.
  const editorProps = useMemo<Omit<EditorProps, 'cancel'> | null>(() => editor && ({
    ...editor,
    lookup: (key, signal) => editor.lookup(key, signal),
  }), [editor, lookupRevision])
  return <Dialog title="Link to Linear" close={close}>
    {editorProps ? <LinkEditor {...editorProps} cancel={close}/>
      : <div className="link-editor">
        {failed ? <p role="alert">Link choices are unavailable. <button type="button" onClick={() => setRetry(value => value + 1)}>Retry</button></p>
          : <p role="status">Loading link choices…</p>}
        <footer><button type="button" onClick={close}>Cancel</button></footer>
      </div>}
  </Dialog>
}
