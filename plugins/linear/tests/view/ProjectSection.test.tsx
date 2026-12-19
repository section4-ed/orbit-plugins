// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ProjectSection } from '../../src/view/ProjectSection'
import { projectTree } from '../../src/data/tree'
import type { Issue } from '../../src/data/types'

afterEach(cleanup)
const parent: Issue = { id: 'p', key: 'ENG-8', title: 'Reporting pipeline', parent:null, projectId:'a', status:'Started',statusType:'started' }
const child: Issue = { ...parent, id:'c', key:'ENG-10', title:'Migrate endpoints', parent:'p', status:'Complete',statusType:'completed' }
const followup: Issue = { ...parent, id:'f', key:'ENG-42', title:'Correct failures', parent:'p' }
const root = {ref:'r', title:'ENG-10 — Review endpoint changes', summary:'Reviewing', provider:'Codex', startedAt:200}
const family = {root:'r', members:[root, {...root, ref:'sub',title:'Check pagination'}],activity:'waiting' as const,openTarget:'sub'}
const byIssue = new Map([
  ['c', [{family,ticket:child}]],
  ['f', [{family,ticket:child,related:true}]],
])
function props() {
  return {
    project: {id:'a',name:'Reporting',key:'P-ENG-2'}, pinned:true, now:2000, query:'', jump:null,
    tree: projectTree([followup,child,parent]), loading:false, error:null, updatedAt:1000, all:false,
    counts:{ waiting:1,working:0 }, direct:[], byIssue,
    folds: {}, changeFold:vi.fn(), pin:vi.fn(), retry:vi.fn(), start:vi.fn(), open:vi.fn(), external:vi.fn(),
    details:async () => '## Verification\n\n- [x] Test both routes',
  }
}
it('opens a live descendant, keeps one primary card and shows formatted details without launching', async () => {
  const input = props()
  render(<ProjectSection {...input} />)
  expect(screen.getAllByText('ENG-10')).toHaveLength(1)
  expect(screen.getByText('1/2')).toBeVisible()
  expect(screen.getByText('Review endpoint changes')).toBeVisible()
  fireEvent.click(screen.getByText('Migrate endpoints'))
  expect(await screen.findByRole('heading', {name:'Verification'})).toBeVisible()
  expect(input.start).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', {name:'Start session on ENG-10'}))
  expect(input.start).toHaveBeenCalledWith('a','c')
})
it('reveals a matching child title through saved folds, then restores the folded project with a launch action', () => {
  const input = {...props(), folds:{ project:false, p:false }}
  const view = render(<ProjectSection {...input} query="pagination" />)
  expect(screen.getByText('Reporting pipeline')).toBeVisible()
  expect(screen.getByText('Migrate endpoints')).toBeVisible()
  expect(input.changeFold).not.toHaveBeenCalled()
  view.rerender(<ProjectSection {...input} all />)
  expect(screen.queryByText('Migrate endpoints')).toBeNull()
  fireEvent.click(screen.getByRole('button',{name:'New session in Reporting'}))
  expect(input.start).toHaveBeenCalledWith('a')
  expect(screen.getByText('1 needs you')).toBeVisible()
})
it('keeps one reachable fallback during a failed move, then puts it under the issue on retry', () => {
  const input = props()
  const view = render(<ProjectSection {...input} tree={projectTree([])} error="Page failed" />)
  fireEvent.click(screen.getByText('Review endpoint changes'))
  expect(input.open).toHaveBeenCalledWith('sub')
  fireEvent.click(screen.getByRole('button', {name:'Retry'}))
  expect(input.retry).toHaveBeenCalledTimes(1)
  view.rerender(<ProjectSection {...input} />)
  expect(screen.getAllByText('Review endpoint changes')).toHaveLength(1)
})
