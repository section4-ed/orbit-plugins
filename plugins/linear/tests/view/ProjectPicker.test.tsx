// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { ProjectPicker } from '../../src/view/ProjectPicker'
import type { IssueMatch } from '../../src/data/types'

afterEach(cleanup)
const projects = [
  { id: 'a', name: 'Reporting infrastructure', key: 'P-ENG-2', mine: true },
  { id: 'b', name: 'Billing', key: 'P-OPS-3', mine: false },
  { id: 'c', name: 'Beta tools', key: 'P-ENG-4', mine: true }
]
const matches = [
  { id:'endpoints', key:'ENG-10', title:'Migrate endpoints', projectId:'a', statusType:null },
  { id:'meter', key:'OPS-10', title:'Instrument metering', projectId:'b', statusType:null }
]
function setup(lookup: (key: string, signal: AbortSignal) => Promise<IssueMatch[]> = vi.fn(async () => matches)) {
  const pick = vi.fn()
  function Picker() {
    const [filters, setFilters] = useState({ mine: false, working: false })
    return <ProjectPicker catalog={{ projects, identity:{ workspaceId:'w', userId:'user', workspaceSlug:'sample' } }}
      filters={filters} setFilters={setFilters} running={new Set(['a', 'b'])}
      pins={['b']} lookup={lookup} choose={pick} dismiss={() => {}} />
  }
  render(<Picker />)
  return { input: screen.getByRole('combobox'), pick, lookup }
}

it('searches project names and project identifiers locally and intersects both filters', () => {
  const { input, lookup } = setup()
  fireEvent.change(input, {target:{value:'infr report'}})
  expect(screen.getAllByRole('option')).toHaveLength(1)
  expect(screen.getByRole('option')).toHaveTextContent('Reporting infrastructure')
  fireEvent.change(input, {target:{value:'P-OPS-3'}})
  expect(screen.getByRole('option')).toHaveTextContent('Billing')
  fireEvent.change(input, {target:{value:''}})
  fireEvent.click(screen.getByLabelText('My projects'))
  fireEvent.click(screen.getByLabelText('Working sessions'))
  expect(screen.getByRole('option')).toHaveTextContent('Reporting infrastructure')
  expect(lookup).not.toHaveBeenCalled()
})

it('requires a choice for an ambiguous number and selects the desired ticket by keyboard', async () => {
  const { input, pick } = setup()
  fireEvent.change(input, {target:{value:'10'}})
  await screen.findByText('Migrate endpoints')
  fireEvent.keyDown(input, {key:'Enter'})
  expect(pick).not.toHaveBeenCalled()
  fireEvent.keyDown(input, {key:'ArrowDown'})
  fireEvent.keyDown(input, {key:'ArrowDown'})
  fireEvent.keyDown(input, {key:'Enter'})
  expect(pick).toHaveBeenCalledWith({project:projects[1], issue:matches[1]})
})

it('uses verified links only and never publishes stale lookups', async () => {
  let resolve!: (value: IssueMatch[]) => void
  const old = new Promise<IssueMatch[]>(r => { resolve = r })
  const lookup = vi.fn(async (key: string) => key === 'ENG-10' ? old : matches.slice(1))
  const { input } = setup(lookup)
  fireEvent.change(input, {target:{value:'https://linear.app/wrong/issue/ENG-10'}})
  expect(lookup).not.toHaveBeenCalled()
  fireEvent.change(input, {target:{value:'https://linear.app/sample/issue/ENG-10'}})
  await screen.findByText('Looking up issues…')
  fireEvent.change(input, {target:{value:'ops-10'}})
  await screen.findByText('Instrument metering')
  resolve(matches)
  await old
  expect(lookup.mock.calls.map(args => args[0])).toEqual(['ENG-10','OPS-10'])
  expect(screen.queryByText('Migrate endpoints')).toBeNull()
})

it('clears filters that hide projects without discarding the search or fetching again', () => {
  const { input, lookup } = setup()
  fireEvent.change(input, {target:{value:'Billing'}})
  fireEvent.click(screen.getByLabelText('My projects'))
  expect(screen.queryByRole('option')).toBeNull()
  fireEvent.click(screen.getByRole('button', {name:'Clear filters'}))
  expect(input).toHaveValue('Billing')
  expect(screen.getByRole('option')).toHaveTextContent('Billing')
  expect(lookup).not.toHaveBeenCalled()
})
