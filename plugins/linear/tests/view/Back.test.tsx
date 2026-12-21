// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { Monitor, type MonitorProps } from '../../src/view/Monitor'
import { projectTree } from '../../src/data/tree'

it('preserves focus through the temporary card shown before the issue page arrives', () => {
  const project = {id:'p1',name:'Reporting',key:'P-ENG-1',mine:true}
  const issue = {id:'endpoint',projectId:project.id,key:'ENG-10',title:'Review endpoint',status:'Todo',statusType:null,parent:null}
  const anchor = {projectId:project.id,issueId:issue.id,ref:'root',offset:0,top:0}
  const props:MonitorProps = {
    connection:{provider:'codex'},
    catalog:{projects:[project],identity:{workspaceId:'workspace',userId:'u',workspaceSlug:'demo'}},
    sections:[{
      project, pinned:true, counts:{waiting:1,working:0}, tree:null, loading:true,error:null,updatedAt:null,
      folds:{}, direct:[],byIssue:new Map([[issue.id,[{family:{
        root:'root', openTarget:'root', activity:'waiting', members:[{
          ref:'root', provider:'Codex', title:'Waiting', summary:'Ready', startedAt:100,
          checks:{passed:1,total:1},created:[],
        }],
      }}]]]), changeFold:vi.fn(),pin:vi.fn(),retry:vi.fn(),start:vi.fn(),
      open:vi.fn(),external:vi.fn(),details:async ()=>'Description',
    }],
    pins:['p1'],running:new Set(),filters:{mine:false,working:false},setFilters:vi.fn(),lookup:async () => [issue],
    choose:vi.fn(),query:'',setQuery:vi.fn(),all:false,includeActive:true,setAll:vi.fn(),setIncludeActive:vi.fn(),
    positions:{normal:anchor,search:null,focusAnchor:anchor},saveAnchor:vi.fn(),jump:null,refresh:vi.fn(),refreshing:false,initialProgress:null,catalogFailed:false,
  }
  const view = render(<Monitor {...props}/>)
  expect(screen.getByText('Waiting')).toBeVisible()
  view.rerender(<Monitor {...props} sections={[{...props.sections[0]!,tree:projectTree([issue]),loading:false}]}/>)
  expect(screen.getByRole('button',{name:/^Waiting · Needs you/})).toHaveFocus()
})
