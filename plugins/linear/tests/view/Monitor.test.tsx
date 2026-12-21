// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Monitor, type MonitorProps } from '../../src/view/Monitor'
import { projectTree } from '../../src/data/tree'

afterEach(cleanup)
const project = {id:'p1',name:'Reporting',key:'P-ENG-1',mine:true}
const issue = {id:'endpoint',projectId:project.id,key:'ENG-10',title:'Migrate endpoints',status:'Todo',statusType:null,parent:null}

function setup(): MonitorProps {
  return {
    connection:{provider:'codex'},
    catalog:{projects:[project],identity:{workspaceId:'workspace',userId:'u',workspaceSlug:'demo'}},
    sections:[{
      project, pinned:true, counts:{waiting:1,working:2}, tree:projectTree([issue]), loading:false,error:null,updatedAt:null,
      folds:{project:false}, direct:[],byIssue:new Map(),changeFold:vi.fn(),pin:vi.fn(),retry:vi.fn(),start:vi.fn(),
      open:vi.fn(),external:vi.fn(),details:async ()=>'Description',
    }],
    pins:['p1'],running:new Set(['p1']),filters:{mine:false,working:false},setFilters:vi.fn(),lookup:async () => [issue],
    choose:vi.fn(),query:'',setQuery:vi.fn(),all:false,includeActive:true,setAll:vi.fn(),setIncludeActive:vi.fn(),
    positions:{normal:null,search:null},saveAnchor:vi.fn(),jump:null,refresh:vi.fn(),refreshing:false,initialProgress:null,catalogFailed:false,
  }
}

it('shows combined load from folded projects and keeps the picker separate from search', async () => {
  const props = setup()
  const view = render(<Monitor {...props}/>)
  expect(screen.getByRole('heading',{level:1,name:'Projects'})).toBeVisible()
  expect(screen.getAllByText('1 needs you')).toHaveLength(2)
  expect(screen.getAllByText('2 working')).toHaveLength(2)
  fireEvent.change(screen.getByRole('searchbox'),{ target:{value:'xyz'} })
  expect(props.setQuery).toHaveBeenCalledWith('xyz')
  view.rerender(<Monitor {...props} query="xyz"/>)
  expect(screen.getByText('1 needs you')).toBeVisible()
  expect(screen.getByText('No matches')).toBeVisible()
  fireEvent.click(screen.getByRole('button',{name:'Choose projects'}))
  const input = screen.getByRole('combobox')
  fireEvent.change(input, { target:{value:'ENG-10'} })
  fireEvent.click(await screen.findByText('Migrate endpoints'))
  expect(props.choose).toHaveBeenCalledWith({issue,project})
  expect(screen.queryByRole('combobox')).toBeNull()
})
it('keeps an empty stack intentional and offers a way to choose projects', () => {
  const props = setup()
  render(<Monitor {...props} sections={[]} pins={[]} includeActive={false} />)
  fireEvent.click(screen.getByText('Browse your Linear projects'))
  expect(screen.getByRole('combobox')).toHaveFocus()
  fireEvent.keyDown(screen.getByRole('combobox'), {key:'Escape'})
  expect(screen.getByRole('button',{name:'Choose projects'})).toHaveFocus()
  fireEvent.click(screen.getByRole('switch', {name:'Include active'}))
  expect(props.setIncludeActive).toHaveBeenCalledWith(true)
  fireEvent.click(screen.getByRole('checkbox', {name:'All issues'}))
  expect(props.setAll).toHaveBeenCalledWith(true)
})
it('shows the active provider beside status in the updated activity layout', () => {
  const props = setup()
  props.sections[0]!.folds = {}
  props.sections[0]!.direct = [{family:{
    root:'root', openTarget:'root', activity:'waiting', members:[{
      ref:'root', provider:'Codex', title:'Review', summary:'Ready', startedAt:100,
      checks:{passed:1, total:1}, created:[],
    }],
  }}]
  render(<Monitor {...props}/>)
  expect(screen.getByText('Codex').closest('.session-first')).toHaveTextContent('Needs you')
})

it('does not revisit project choices as the activity clock ticks', () => {
  vi.useFakeTimers()
  try {
    const props = setup()
    const read = vi.fn(() => project.name)
    props.catalog.projects = [{...project, get name() { return read() }}]
    render(<Monitor {...props}/>)
    fireEvent.click(screen.getByRole('button',{name:'Choose projects'}))
    expect(read).toHaveBeenCalled()
    read.mockClear()
    act(() => { vi.advanceTimersByTime(3000) })
    expect(read).not.toHaveBeenCalled()
  } finally {
    vi.useRealTimers()
  }
})
