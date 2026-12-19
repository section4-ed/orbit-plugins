// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { TicketChip } from '../../src/view/TicketChip'
import { displayTitle } from '../../src/view/title'
import { IssueMarkdown } from '../../src/view/IssueMarkdown'

afterEach(cleanup)
const ticket = { key: 'ENG-10', status: 'Ready for review', statusType: 'started', url: 'https://linear.app/sample/issue/ENG-10' }

describe('issue references', () => {
  it('offers the same exact status to mouse and keyboard and opens the verified destination only on click', () => {
    const open = vi.fn()
    render(<TicketChip ticket={ticket} onOpen={open} />)
    const chip = screen.getByRole('button', { name: /Open in Linear.*ENG-10/ })
    expect(chip).toHaveAccessibleDescription('Ready for review')
    fireEvent.mouseEnter(chip)
    expect(screen.getByRole('tooltip')).toHaveTextContent('Ready for review')
    fireEvent.mouseLeave(chip)
    fireEvent.focus(chip)
    expect(screen.getByRole('tooltip')).toHaveTextContent('Ready for review')
    expect(open).not.toHaveBeenCalled()
    fireEvent.click(chip)
    expect(open).toHaveBeenCalledWith(ticket.url)
  })

  it('does not invent a link when status or destination is missing', () => {
    const open = vi.fn()
    render(<TicketChip ticket={{ key: 'QA-20' }} onOpen={open} />)
    const label = screen.getByText('QA-20')
    expect(screen.queryByRole('button')).toBeNull()
    fireEvent.click(label)
    expect(open).not.toHaveBeenCalled()
    expect(label.closest('[tabindex]')).toHaveAccessibleDescription('Unknown status')
  })

  it('can label a picker choice without a nested interactive control', () => {
    render(<button><TicketChip ticket={ticket} /></button>)
    expect(screen.getAllByRole('button')).toHaveLength(1)
    expect(screen.getByText('ENG-10')).toBeVisible()
  })

  it.each([
    ['ENG-10 — Review endpoint changes', 'ENG-10', 'Review endpoint changes'],
    ['[ENG-10] Review', 'ENG-10', 'Review'],
    ['ENG-10: Deploy', 'ENG-10', 'Deploy'],
    ['ENG-10 — Review', null, 'ENG-10 — Review'],
    ['ENG-10 — Review', 'ENG-1', 'ENG-10 — Review'],
    ['ENG-10', 'ENG-10', 'ENG-10'],
    ['ENG-10 — ENG-18 migration', 'ENG-10', 'ENG-10 — ENG-18 migration'],
    ['Validate ENG-10', 'ENG-10', 'Validate ENG-10'],
    ['ENG-10 — …', 'ENG-10', 'ENG-10 — …'],
    ['P-ENG-10 — Review', 'ENG-10', 'P-ENG-10 — Review'],
  ])('shows %s with a visible %s reference', (raw, key, expected) => {
    expect(displayTitle(raw, key)).toBe(expected)
  })
})

it('formats untrusted detail without loading remote media, following links, or mounting HTML', () => {
  const body = '## Verification\n\n- [x] Run **checks**\n- [ ] Review `api.ts`\n\n[Follow](https://example.org) ![chart](https://example.org/a.png)\n\n<script>alert(1)</script>'
  const { container } = render(<IssueMarkdown body={body} />)
  expect(screen.getByRole('heading', { name: 'Verification' })).toBeVisible()
  expect(screen.getByText('checks').tagName).toBe('STRONG')
  expect(screen.getByText('api.ts').tagName).toBe('CODE')
  expect(screen.getByText('Follow')).toBeVisible()
  expect(screen.getAllByRole('checkbox')[0]).toBeChecked()
  expect(container.querySelector('script,img,iframe,a,form')).toBeNull()
})

it('shows the full long key on focus when the compact chip may truncate it', () => {
  render(<TicketChip ticket={{key:'DATAINFRASTRUCTURE-1048576',status:'Todo'}} onOpen={vi.fn()} />)
  fireEvent.focus(screen.getByText('DATAINFRASTRUCTURE-1048576').closest('[tabindex]')!)
  expect(screen.getByRole('tooltip')).toHaveTextContent('DATAINFRASTRUCTURE-1048576')
  expect(screen.getByRole('tooltip')).toHaveTextContent('Todo')
})
