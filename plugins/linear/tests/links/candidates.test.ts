import { describe, expect, it } from 'vitest'
import { sampleIdentity, sampleIssueIds, sampleIssues } from '../../preview/fixtures'
import { detectCandidates, inferFromTitle } from '../../src/links/candidates'
import type { Family, SessionEvidence } from '../../src/links/types'

function family(root: string, title: string, evidence?: SessionEvidence): Family {
  return {
    root, activity: 'working', openTarget: root,
    members: [{ ref: root, title, activity: 'working', summary: '', provider: 'Codex',
      startedAt: 1, checks: { passed: 0, total: 0 }, created: [] }],
    ...(evidence && { evidence }),
  }
}

describe('local session candidates', () => {
  it.each([
    ['Orbit Linear view · P-TOOL-135', null],
    ['Design P-DESIGN-TOOL-135', null],
    ['Review 135', null],
    ['Review ENG-10 and ENG-42', null],
    ['ENG-10 · review eng-10', 'ENG-10'],
    ['[Ticket ENG-42](https://linear.app/orbit-sample/issue/ENG-10/changes)', 'ENG-10'],
    ['https://example.com/ENG-42', null],
    ['https://linear.app/orbit-sample/issue/ENG-10/../../../another/issue/ENG-42', null],
    ['https://linear.app/orbit-sample/issue/ENG-10/%2e%2e/.%2e/%2e%2E/another/issue/ENG-42', null],
    ['[ENG-10](https://linear.app/orbit-sample/issue/ENG-10/slug%2f..%2f..%2f..%2fanother)', null],
    ['https://linear.app/orbit-sample/issue/ENG-10/review?return=../../example', 'ENG-10'],
    ['Review DATAINFRASTRUCTURE-1048576', 'DATAINFRASTRUCTURE-1048576'],
  ])('finds one eligible key in %s', (title, key) => expect(inferFromTitle(title)).toBe(key))

  it('uses an independent title over the first instruction and dedicated checkout', () => {
    const root = family('review', 'ENG-10 Review endpoints', {
      firstInstruction: { text: 'Implement ENG-42', optedIn: true },
      checkout: { branch: 'codex/DES-10-preview', worktree: { name: 'preview', path: '/work/preview' } },
    })
    expect(detectCandidates([root], sampleIdentity).get(root.root)).toEqual({
      automatic: { key: 'ENG-10', source: 'title', scoped: false },
      suggestions: [
        { key: 'ENG-42', source: 'message', scoped: false },
        { key: 'DES-10', source: 'branch', scoped: false },
      ],
    })
  })

  it('requires opt-in and direct intent before a title copied from an instruction can link', () => {
    const text = 'Use ENG-10 as an example'
    const roots = [
      family('copied', text, { firstInstruction: { text, optedIn: true } }),
      family('disabled', 'Review endpoints', {
        firstInstruction: { text: 'Review ENG-10', optedIn: false },
      }),
      family('direct', 'Review endpoints', {
        firstInstruction: { text: 'Please review ENG-10', optedIn: true },
      }),
      family('hidden', 'ENG-10 Review endpoints', {
        titleFromInstruction: true, firstInstruction: { text: 'ENG-10 Review endpoints', optedIn: false },
      }),
    ]
    const candidates = detectCandidates(roots, sampleIdentity)
    expect(candidates.get('copied')).toEqual({
      automatic: null, suggestions: [{ key: 'ENG-10', source: 'message', scoped: false }],
    })
    expect(candidates.get('disabled')).toEqual({ automatic: null, suggestions: [] })
    expect(candidates.get('direct')?.automatic).toMatchObject({ key: 'ENG-10', source: 'message' })
    expect(candidates.get('hidden')?.automatic).toBeNull()
  })

  it('keeps ambiguous strongest evidence and shared branches as suggestions', () => {
    const worktree = { name: 'codex/DES-10-preview', path: '/work/preview' }
    const roots = [
      family('ambiguous', 'Review ENG-10 and ENG-42', {
        firstInstruction: { text: 'Implement MOB-12', optedIn: true },
      }),
      family('shared', 'Enable the preview', { checkout: { worktree } }),
      family('another', 'Retained conversation', { checkout: { path: worktree.path } }),
      family('dedicated', 'Update the report', {
        checkout: { worktree: { name: 'codex/ENG-10-weekly', path: '/work/weekly' } },
      }),
    ]
    const candidates = detectCandidates(roots, sampleIdentity)
    expect(candidates.get('ambiguous')?.automatic).toBeNull()
    expect(candidates.get('ambiguous')?.suggestions.map(item => item.key)).toEqual(['ENG-10', 'ENG-42', 'MOB-12'])
    expect(candidates.get('shared')).toEqual({
      automatic: null, suggestions: [{ key: 'DES-10', source: 'worktree', scoped: false }],
    })
    expect(candidates.get('dedicated')?.automatic).toMatchObject({ key: 'ENG-10', source: 'worktree' })
  })

  it('uses only the selected workspace URL as evidence and leaves created tickets independent', () => {
    const roots = [
      family('ours', '[Review](https://linear.app/orbit-sample/issue/ENG-10/review)'),
      family('theirs', '[ENG-10](https://linear.app/other/issue/ENG-10/review)'),
      family('created', 'Weekly review'),
      family('bare', 'Review ENG-42'),
    ]
    const created = sampleIssues.find(issue => issue.id === sampleIssueIds.followUp)!
    roots[2]!.members[0]!.created = [created]
    roots[3]!.members[0]!.created = [created]
    const candidates = detectCandidates(roots, sampleIdentity)
    expect(candidates.get('ours')?.automatic).toMatchObject({ key: 'ENG-10', scoped: true })
    expect(candidates.get('theirs')).toEqual({ automatic: null, suggestions: [] })
    expect(candidates.get('created')).toEqual({
      automatic: null, suggestions: [{ key: 'ENG-42', source: 'created', scoped: true }],
    })
    expect(candidates.get('bare')?.automatic?.scoped).toBe(false)
  })
})

it('leaves historical evidence alone after erasure until the user opts back in', () => {
  const row = family('test','ENG-10', {
    inferenceDisabled:true,
    checkout:{worktree:{name:'ENG-10',path:'/work/eng-10'}},
  })
  expect(detectCandidates([row],sampleIdentity).get('test')?.automatic).toBeNull()
})
