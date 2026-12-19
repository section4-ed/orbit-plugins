import { createRoot } from 'react-dom/client'
import { Preview } from './Preview'
import '../src/view/theme.css'

const root = document.getElementById('root')
if (root) createRoot(root).render(<Preview />)
