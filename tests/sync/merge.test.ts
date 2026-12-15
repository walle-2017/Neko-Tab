import assert from 'node:assert/strict'
import { test } from 'node:test'
import { merge, resolveConflicts } from '../../src/sync/merge.ts'

test('independent setting changes merge without overwriting', () => {
  assert.deepEqual(merge({ theme: 'carbon', clock: '24h' }, { theme: 'nord', clock: '24h' }, { theme: 'carbon', clock: '12h' }), {
    value: { theme: 'nord', clock: '12h' }, conflicts: []
  })
})
test('same field conflict requires an explicit choice', () => {
  const result = merge({ theme: 'carbon' }, { theme: 'nord' }, { theme: 'paper' })
  assert.equal(result.conflicts.length, 1)
  assert.throws(() => resolveConflicts(result, {}))
  assert.deepEqual(resolveConflicts(result, { '["theme"]': 'remote' }), { theme: 'paper' })
})
test('deletion propagates to an unchanged peer', () => {
  assert.deepEqual(merge({ a: { title: 'A' } }, {}, { a: { title: 'A' } }), { value: {}, conflicts: [] })
})
test('delete versus edit remains a conflict', () => {
  const result = merge({ a: { title: 'A' } }, {}, { a: { title: 'B' } })
  assert.equal(result.conflicts.length, 1)
  assert.deepEqual(resolveConflicts(result, { '["a"]': 'remote' }), { a: { title: 'B' } })
  assert.deepEqual(resolveConflicts(result, { '["a"]': 'local' }), {})
})
test('new distinct items survive first merge', () => {
  assert.deepEqual(merge(undefined, { a: 1 }, { b: 2 }), { value: { a: 1, b: 2 }, conflicts: [] })
})
test('identical concurrent edits do not conflict', () => {
  assert.deepEqual(merge('a', 'b', 'b'), { value: 'b', conflicts: [] })
})
test('concurrent reorder is not silently overwritten', () => {
  assert.equal(merge(['a','b','c'], ['b','a','c'], ['a','c','b']).conflicts.length, 1)
})
test('untrusted object keys cannot change the prototype', () => {
  const value = merge(undefined, JSON.parse('{"__proto__":{"polluted":true}}'), { a: 1 }).value
  assert.equal(Object.getPrototypeOf(value), Object.prototype)
  assert.equal(({} as Record<string, unknown>).polluted, undefined)
})

test('independent Quick Link reorders use common ancestor',()=>{
 const path=['quickLinks','bookmarkOrder','c']
 assert.deepEqual(merge(['a','b','c','d'],['b','a','c','d'],['a','b','d','c'],path),{value:['b','a','d','c'],conflicts:[]})
 assert.equal(merge(['a','b','c'],['b','a','c'],['a','c','b'],path).conflicts.length,1)
 assert.equal(merge(['a','b','c'],['x','a','b'],['a','x','b'],path).conflicts.length,1)
})
test('independent insertions merge with an unrelated reorder',()=>{
 const path=['quickLinks','categoryOrder']
 assert.deepEqual(merge(['a','b','c'],['a','x','b','c'],['a','c','b'],path).conflicts.length,0)
})
