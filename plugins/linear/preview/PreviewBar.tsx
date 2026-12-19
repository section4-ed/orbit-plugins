import { FolderKanban, House, Moon, Orbit, Sun } from 'lucide-react'
import { Controls, type SampleEvent } from './controls'
import './bar.css'
import './controls.css'

export type Page = 'home' | 'projects'
export type Theme = 'light' | 'dark'
type BarProps = {
  account: string
  page: Page
  theme: Theme
  setTheme: (value: Theme) => void
  navigate: (value: Page) => void
  onEvent: (event: SampleEvent) => void
}

export function PreviewBar({ account, page, theme, setTheme, navigate, onEvent }: BarProps) {
  const next = theme === 'dark' ? 'light' : 'dark'
  return <header className="preview-bar">
    <div className="preview-line">
      <span className="brand"><Orbit size={21} aria-hidden/><span>Orbit</span></span>
      <nav aria-label="Orbit">
        <button type="button" aria-current={page === 'home' ? 'page' : undefined}
          onClick={() => navigate('home')}><House size={15} aria-hidden/>Home</button>
        <button type="button" aria-current={page === 'projects' ? 'page' : undefined}
          onClick={() => navigate('projects')}><FolderKanban size={15} aria-hidden/>Projects</button>
      </nav>
      <Controls account={account} onEvent={onEvent}/>
      <button type="button" className="theme-toggle" aria-label={'Use ' + next + ' theme'}
        title={'Use ' + next + ' theme'} onClick={() => setTheme(next)}>
        {next === 'light' ? <Sun size={17} aria-hidden/> : <Moon size={17} aria-hidden/>}
      </button>
    </div>
  </header>
}
