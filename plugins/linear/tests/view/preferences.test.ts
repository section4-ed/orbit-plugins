import { expect, it } from 'vitest'
import { decodePreferences, defaults } from '../../src/view/preferences'
import { previewStorage } from '../../preview/storage'

const identity = { workspaceId: 'w', userId: 'u', workspaceSlug:'sample' }
const store = () => {
  const items = new Map<string, string>()
  return {
    getItem:(key:string) => items.get(key) ?? null,
    setItem:(key:string, value:string) => { items.set(key,value) },
    removeItem:(key:string) => { items.delete(key) },
  }
}

it('restores pins from a prior selection only when the stack is absent', () => {
  const seed = defaults(['b','a'])
  expect(decodePreferences(undefined, seed).pins).toEqual(['b','a'])
  expect(decodePreferences({pins:[]},seed).pins).toEqual([])
  expect(decodePreferences({pins:['c','b','c',false]},seed).pins).toEqual(['c','b'])
  expect(decodePreferences({pins:'a'},seed).pins).toEqual([])
  expect(decodePreferences({pins:['c'], all:true, includeActive:false},seed)).toMatchObject({all:true,includeActive:false})
})

it('keeps each user’s stored pins, explicit folds and independent filters apart on reset', () => {
  const storage = store()
  const first = previewStorage(identity, storage)
  const second = previewStorage({...identity,userId:'v'},storage)
  first.write('preferences', {...defaults([]), folds:{a:{project:false}},filters:{working:true, mine:false}})
  second.write('preferences', defaults(['c']))
  const restored = decodePreferences(first.read('preferences'), defaults(['a','b']))
  expect(restored).toMatchObject({pins:[], folds:{a:{project:false}}, filters:{working:true,mine:false}})
  first.reset()
  expect(first.read('preferences')).toBeNull()
  expect(second.read('preferences')).toMatchObject({pins:['c']})
})

it('recovers from malformed data and keeps preferences usable with storage disabled', () => {
  const failed = () => { throw Error('Storage disabled') }
  const memory = previewStorage(identity, {getItem:failed,setItem:failed,removeItem:failed})
  memory.write('preferences', {pins:[]})
  expect(memory.read('preferences')).toEqual({pins:[]})
  const invalid = previewStorage(identity, { ...store(), getItem:()=>'{incomplete' })
  expect(invalid.read('preferences')).toBeNull()
})

it('guards every preference write from a view opened before reset', () => {
  const backend = store()
  const operator = previewStorage(identity, backend)
  const stale = previewStorage(identity, backend)
  operator.write('preferences', { pins: ['before-reset'] })
  operator.reset()

  const current = previewStorage(identity, backend)
  current.write('preferences', { pins: ['fresh-pin'] })
  stale.write('preferences', { pins: ['stale-pin'] })
  stale.write('anchor', { projectId: 'stale-pin', offset: 20 })
  stale.write('titles', { root: 'A stale title' })
  stale.write('theme', 'light')
  expect(current.read('preferences')).toEqual({ pins: ['fresh-pin'] })
  expect(current.read('anchor')).toBeNull()
  expect(current.read('titles')).toBeNull()
  expect(current.read('theme')).toBeNull()
})
