import { useEffect, useState } from 'react'
import { Dialog } from '../src/view/LinkDialog'
import { Pencil } from 'lucide-react'
import { Activity } from '../src/view/Activity'
import type { ProjectsModel } from '../src/view/state'

type State = ReturnType<ProjectsModel['getSnapshot']>

export function Home({ state, model, edit, rename }: {
  state: State
  model: ProjectsModel
  edit: (root: string) => void
  rename: (root: string) => void
}) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])

  return <main className="preview-page">
    <h1>Home</h1>
    <div className="home-sessions">
      {state.placement.home.filter(family => family.activity !== 'earlier').map(family => {
        const placement = state.placement.byRoot.get(family.root)
        const projectName = state.homeCatalog?.projects.find(project => project.id === placement?.projectId)?.name
        const root = family.members.find(member => member.ref === family.root)
        return <div className="home-session" key={family.root}>
          <Activity family={family} now={now} home ticket={placement?.issue} projectName={projectName}
            open={model.open} external={model.external} edit={edit}/>
          {root && <button className="preview-rename" type="button" title="Rename"
            aria-label={'Rename · ' + root.title} onClick={() => rename(root.ref)}><Pencil size={15} aria-hidden/></button>}
        </div>
      })}
    </div>
  </main>
}

export function RenameDialog({ title, rename, close }: { title: string, rename: (title: string) => void, close: () => void }) {
  const [value, setValue] = useState(title)
  return <Dialog title="Rename sample session" close={close}>
    <form className="rename-form" onSubmit={event => {
      event.preventDefault()
      if (value.trim()) rename(value.trim())
    }}>
      <label>Session title <input autoFocus value={value} onChange={event => setValue(event.target.value)}/></label>
      <footer>
        <button type="button" onClick={close}>Cancel</button>
        <button type="submit" disabled={!value.trim() || value.trim() === title}>Save</button>
      </footer>
    </form>
  </Dialog>
}
