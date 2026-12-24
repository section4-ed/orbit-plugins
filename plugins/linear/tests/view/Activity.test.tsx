// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Activity } from '../../src/view/Activity'

afterEach(cleanup)

const ticket = { id: 'e10', key: 'ENG-10', title: 'Migrate endpoints', projectId: 'p', url: 'https://linear.app/sample/issue/ENG-10', statusType: null }
const created = { ...ticket, id: 'e42', key: 'ENG-42', url: 'https://linear.app/sample/issue/ENG-42' }
const root = { ref: 'r', title: 'ENG-10 — Review endpoint changes', activity: 'working' as const, summary: 'Reviewing changes',
  provider: 'Codex', startedAt: 1000, branch: 'endpoint-review', checks: {passed: 4, total: 5}, created: [created] }
const child = { ref: 'c', title: 'Check pagination', summary: 'Approve running the migration', activity: 'waiting' as const, provider: 'Codex', startedAt: 21000 }
const family = { root: 'r', members: [root, child], openTarget: 'c', activity: 'waiting' as const }

it('keeps the root title, opens the waiting child and edits the root', () => {
  const open = vi.fn(), edit = vi.fn(), external = vi.fn()
  render(<Activity family={family} ticket={ticket} open={open} external={external} edit={edit} now={121000} />)
  expect(screen.getByText('Review endpoint changes')).toBeVisible()
  expect(screen.queryByText('ENG-10')).toBeNull()
  expect(screen.getByText('Needs you')).toBeVisible()
  expect(screen.getByText('Check pagination')).toBeVisible()
  expect(screen.getByText('Approve running the migration')).toBeVisible()
  expect(screen.getByText('endpoint-review')).toBeVisible()
  expect(screen.getByText('4/5')).toBeVisible()
  expect(screen.getByText('2m')).toBeVisible()
  fireEvent.click(screen.getByRole('button', {name: /Link to Linear/}))
  expect(edit).toHaveBeenCalledWith('r')
  fireEvent.click(screen.getByText('ENG-42'))
  expect(external).toHaveBeenCalledWith(created.url)
  expect(open).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText('Review endpoint changes'))
  expect(open).toHaveBeenCalledWith('c')
})

it('displays the primary chip only on Home and keeps distinct created tickets', () => {
  const { rerender } = render(<Activity home family={family} ticket={ticket} open={vi.fn()} external={vi.fn()} now={121000} />)
  expect(screen.getAllByText('ENG-10')).toHaveLength(1)
  expect(screen.getByText('ENG-42')).toBeVisible()
  expect(screen.getByText('Review endpoint changes').closest('button')).toHaveAccessibleName(/ENG-10 — Review endpoint changes/)
  rerender(<Activity family={family} open={vi.fn()} external={vi.fn()} now={121000} />)
  expect(screen.getByText(root.title)).toBeVisible()
})

it('uses native activity details and recognizes the primary issue by workspace and key', () => {
  const primary = { ...ticket, id: crypto.randomUUID() }
  const projected = { ...ticket, id: ticket.key }
  const other = { ...projected, url: 'https://linear.app/other/issue/ENG-10' }
  const linked = { ...family, waitingLabel:'Approval', openLabel:'Open child', members:[
    { ...root, created:[projected, other] }, { ...child, stepLine:'Waiting for approval' },
  ] }
  render(<Activity family={linked} ticket={primary} open={vi.fn()} external={vi.fn()} now={121000}/>)
  expect(screen.getByRole('button',{name:/Approval · Open child/})).toBeVisible()
  expect(screen.getByText('Waiting for approval')).toBeVisible()
  expect(screen.getAllByText(ticket.key)).toHaveLength(1)
  expect(screen.queryByText(/created issues/)).toBeNull()
  cleanup()
  linked.members[0] = { ...root, created:[projected] }
  render(<Activity family={linked} ticket={primary} open={vi.fn()} external={vi.fn()} now={121000}/>)
  expect(screen.queryByText(ticket.key)).toBeNull()
})

it('prefers live family activity over the root’s previous summary', () => {
  const working = { ...family, openTarget: root.ref, activity: 'working' as const, stepLine: 'Running checks' }
  render(<Activity family={working} open={vi.fn()} external={vi.fn()} now={121000}/>)
  expect(screen.getByText('Running checks')).toBeVisible()
  expect(screen.queryByText(root.summary)).toBeNull()
})
