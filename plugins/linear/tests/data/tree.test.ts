import { describe, expect, it } from 'vitest'
import { projectTree } from '../../src/data/tree'
import type { Issue } from '../../src/data/types'
import { projectId } from '../fixtures/pages'

function issue(key: string, parent: string | null = null): Issue {
  return {
    id: key,
    key,
    title: key,
    parent,
    projectId,
    status: 'Todo',
    statusType: 'unstarted',
  }
}

describe('projectTree', () => {
  it('orders sibling numbers, with the team key breaking ties', () => {
    const siblings = projectTree([issue('ENG-10'), issue('ENG-9'), issue('ENG-2')]).roots.map(branch => branch.issue)
    expect(siblings.map(i => i.key)).toEqual(['ENG-2', 'ENG-9', 'ENG-10'])

    const ties = projectTree([issue('ENG-10'), issue('DES-10'), issue('ENG-9007199254740993'), issue('ENG-9007199254740992')])
    expect(ties.roots.map(branch => branch.issue.key)).toEqual(['DES-10', 'ENG-10', 'ENG-9007199254740992', 'ENG-9007199254740993'])
  })

  it('indexes nested issues by UUID and keeps an absent parent visible', () => {
    const parent = { ...issue('ENG-2'), id: '329ee213-7d02-43dc-a33b-9f1abce8353d' }
    const child = { ...issue('ENG-10', 'ENG-2'), id: 'a0ce8d17-8d3a-4488-9c2c-402cc6985049' }
    const grandchild = issue('DES-10', child.id)
    const orphan = issue('ENG-4', 'ENG-44')
    const { roots, byId } = projectTree([grandchild, child, orphan, parent])
    expect(roots.map(branch => branch.issue.key)).toEqual(['ENG-2', 'ENG-4'])
    expect(roots[0]?.children[0]?.children[0]?.issue).toBe(grandchild)
    expect(byId.get(child.id)).toMatchObject({ issue: child, parentId: parent.id, missingParent: false })
    expect(byId.get(orphan.id)).toMatchObject({ parentId: null, missingParent: true })
  })

  it('breaks only the cycle at its first ordered member, regardless of input order', () => {
    const rows = [issue('ENG-1', 'ENG-4'), issue('ENG-3', 'ENG-4'), issue('ENG-4', 'ENG-3'), issue('ENG-8', 'ENG-8')]
    const normal = projectTree(rows)
    const reversed = projectTree([...rows].reverse())
    expect(normal).toEqual(reversed)
    expect(normal.roots.map(branch => branch.issue.key)).toEqual(['ENG-3', 'ENG-8'])
    expect(normal.byId.get('ENG-4')?.children.map(branch => branch.issue.key)).toEqual(['ENG-1'])
    expect(normal.byId.get('ENG-1')?.parentId).toBe('ENG-4')
    expect(normal.byId.size).toBe(rows.length)
  })
})
