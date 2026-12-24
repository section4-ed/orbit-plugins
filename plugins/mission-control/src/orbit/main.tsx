import { createRoot } from 'react-dom/client'
import { OrbitView } from './entry'

const container = document.createElement('div')
document.body.append(container)
const root = createRoot(container)
let generation = 0
const dispose = window.orbitPlugin.views.onOpen(({ kind, theme }) => {
  const html = document.documentElement
  html.dataset.theme = theme.mode === 'dark' ? 'dark' : 'light'
  if (theme.background) html.style.setProperty('--canvas', theme.background)
  if (theme.foreground) html.style.setProperty('--text', theme.foreground)
  root.render(<OrbitView key={++generation} kind={kind} api={window.orbitPlugin.projects} />)
})
window.addEventListener(
  'pagehide',
  () => {
    dispose()
    root.unmount()
  },
  { once: true },
)
