// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Controls } from '../../preview/controls'

afterEach(cleanup)

it('keeps sample controls behind a keyboard-accessible disclosure and returns focus after an event', () => {
  const onEvent = vi.fn()
  render(<Controls onEvent={onEvent} account="Acme" />)
  const button = screen.getByRole('button', {name: 'Sample data'})
  expect(button).toHaveAttribute('aria-expanded', 'false')
  fireEvent.click(button)
  expect(screen.getByText('Acme')).toBeVisible()
  fireEvent.click(screen.getByRole('button', {name:'Needs you'}))
  expect(onEvent).toHaveBeenCalledWith('waiting')
  expect(button).toHaveFocus()
  expect(button).toHaveAttribute('aria-expanded', 'false')
  fireEvent.click(button)
  fireEvent.keyDown(screen.getByRole('button', {name:'Reset sample data'}), {key:'Escape'})
  expect(button).toHaveFocus()
  expect(onEvent).toHaveBeenCalledTimes(1)
})

it('can switch the sample account, trigger a failed move, and reset without a real connection', () => {
  const onEvent = vi.fn()
  render(<Controls onEvent={onEvent} account="Acme" />)
  for (const name of ['Move ENG-10 and fail its page', 'Switch account', 'Reset sample data']) {
    fireEvent.click(screen.getByRole('button', {name:'Sample data'}))
    fireEvent.click(screen.getByRole('button', {name}))
  }
  expect(onEvent.mock.calls).toEqual([['move'], ['account'], ['reset']])
})
