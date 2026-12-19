// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { PreviewBar } from '../../preview/PreviewBar'

afterEach(cleanup)
it('places Projects immediately after Home, exposes sample controls and uses the selected theme', () => {
  const navigate = vi.fn()
  const theme = vi.fn()
  render(<PreviewBar account="Sample" page="projects" navigate={navigate} theme="dark" setTheme={theme} onEvent={vi.fn()} />)
  const tabs = within(screen.getByRole('navigation')).getAllByRole('button')
  expect(tabs.map(b => b.textContent)).toEqual(['Home', 'Projects'])
  expect(tabs[1]).toHaveAttribute('aria-current','page')
  fireEvent.click(tabs[0]!)
  expect(navigate).toHaveBeenCalledWith('home')
  fireEvent.click(screen.getByRole('button', {name: 'Use light theme'}))
  expect(theme).toHaveBeenCalledWith('light')
  expect(screen.getByText('Sample data')).toBeVisible()
})
