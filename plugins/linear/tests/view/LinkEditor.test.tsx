// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { LinkEditor } from '../../src/view/LinkEditor'

afterEach(cleanup)

const catalog = {
  identity: { workspaceId: 'workspace', userId: 'u', workspaceSlug: 'sample' },
  projects: [{ id: 'a', key: 'P-ENG-2', name: 'Reporting', mine: true }, { id: 'b', key: 'P-ENG-3', name: 'Mobile', mine: false }]
}
const primary = { id:'issue', title:'Migrate endpoints', key:'ENG-10', statusType:null, projectId:'a' }
const followup = { id:'later', title:'Rate limits', key:'ENG-42', statusType:null, projectId:'b' }
const linked = { primary:'issue', directProjectId:null, related:['later'], revision:5 }
const save = vi.fn()
const cancel = vi.fn()
function setup(current: typeof linked | null = null) {
  save.mockReset()
  cancel.mockReset()
  render(<LinkEditor family={{root:'r'}} current={current} catalog={catalog} matches={[primary, followup]}
    reason={current ? 'Chosen at launch' : undefined} suggestions={[]}
    lookup={async key => [primary, followup].filter(i => i.key.endsWith(key))}
    save={save} cancel={cancel} />)
}
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
const search = (value:string) => fireEvent.change(screen.getByRole('combobox'), {target:{ value }})

it('10 in Home’s Project picker links only the project and waits for Save', async () => {
  setup()
  expect(screen.getByLabelText('My projects')).toBeChecked()
  expect(screen.queryByLabelText('Working sessions')).toBeNull()
  expect(screen.queryByText('Mobile')).toBeNull()
  search('10')
  fireEvent.click(await screen.findByText('Migrate endpoints'))
  expect(save).not.toHaveBeenCalled()
  press('Save')
  await waitFor(() => expect(save).toHaveBeenCalledWith({ root:'r', primary:null, directProjectId:'a', related:[], expectedRevision:0 }))
})
it('shows the reason, promotes a related issue and keeps the original unless explicitly removed', () => {
  setup(linked)
  expect(screen.getByText('Chosen at launch')).toBeVisible()
  press('Make ENG-42 primary')
  press('Save')
  expect(save).toHaveBeenCalledWith({root:'r', primary:'later', directProjectId:null, related:['issue'], expectedRevision:5})
})
it('supports staged link removal and cancellation without calling save', () => {
  setup(linked)
  press('Unlink')
  press('Cancel')
  expect(cancel).toHaveBeenCalled()
  expect(save).not.toHaveBeenCalled()
})
it('keeps the edition open after a conflict, never overwriting another decision', async () => {
  setup(linked)
  save.mockRejectedValueOnce({code:'conflict'})
  press('Remove ENG-42')
  press('Save')
  expect(await screen.findByRole('alert')).toHaveTextContent(/changed/)
  expect(save).toHaveBeenCalledTimes(1)
  expect(cancel).not.toHaveBeenCalled()
})
it('keeps the primary when adding a related suggestion, and supports explicit unlink', async () => {
  setup({...linked, related:[]})
  search('42')
  fireEvent.click(await screen.findByText('Rate limits'))
  press('Save')
  expect(save).toHaveBeenCalledWith({root:'r', primary:'issue', directProjectId:null, related:['later'], expectedRevision:5})
  cleanup()
  setup(linked)
  press('Unlink')
  press('Save')
  expect(save).toHaveBeenCalledWith({root:'r', primary:null, directProjectId:null, related:[], expectedRevision:5})
})
