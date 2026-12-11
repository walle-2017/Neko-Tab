import assert from 'node:assert/strict'
import { test } from 'node:test'
import { RevisionGraph, parseRevision, mergeSelectedGroups } from '../../src/sync/revisions.ts'
import type { JsonObject } from '../../src/sync/merge.ts'

function revision(id: string, parents: string[], data: JsonObject = {}) {
  return { format: 'neko-tab-cloud-sync', schemaVersion: 1, revisionId: id, parents, deviceId: 'device', updatedAt: '2026-12-11T00:00:00Z', data }
}
test('concurrent uploads are separate heads and independent edits merge', () => {
  const graph = new RevisionGraph([
    revision('base', [], { a: 1, b: 1 }),
    revision('left', ['base'], { a: 2, b: 1 }),
    revision('right', ['base'], { a: 1, b: 2 })
  ])
  assert.deepEqual(graph.heads(), ['left','right'])
  assert.deepEqual(graph.mergePair('left','right'), { value: { a: 2, b: 2 }, conflicts: [] })
})
test('offline unchanged peer cannot resurrect a deleted item', () => {
  const graph = new RevisionGraph([
    revision('base', [], { links: { a: 'A', b: 'B' } }),
    revision('deleted', ['base'], { links: { a: 'A' } }),
    revision('offline', ['base'], { links: { a: 'edited A', b: 'B' } })
  ])
  assert.deepEqual(graph.mergePair('deleted','offline'), { value: { links: { a:'edited A' } }, conflicts: [] })
})
test('merge revision closes both branches', () => {
  const graph = new RevisionGraph([revision('base', []), revision('a',['base']), revision('b',['base']), revision('merged',['a','b'])])
  assert.deepEqual(graph.heads(), ['merged'])
  assert.deepEqual(graph.commonAncestors('a','merged'), ['a'])
})
test('incomplete or cyclic history is rejected', () => {
  assert.throws(() => new RevisionGraph([revision('a',['missing'])]), /Missing/)
  assert.throws(() => new RevisionGraph([revision('a',['b']), revision('b',['a'])]), /Cyclic/)
  assert.throws(() => new RevisionGraph([revision('a',[]), revision('a',[])]), /Duplicate/)
})
test('independent roots require explicit first-sync reconciliation', () => {
  const graph = new RevisionGraph([revision('a',[]), revision('b',[])])
  assert.throws(() => graph.mergePair('a','b'), /explicit/)
})
test('invalid schema or revision metadata is rejected', () => {
  assert.throws(() => parseRevision({ ...revision('a',[]), schemaVersion: 2 }))
  assert.throws(() => parseRevision({ ...revision('a',[]), data: [] }))
  assert.throws(() => parseRevision(revision('a',['a'])))
})
test('scope opt-out preserves cloud content', () => {
  const result = mergeSelectedGroups({ theme:'a', notes:'old' }, { theme:'b' }, { theme:'a', notes:'remote' }, ['theme'])
  assert.deepEqual(result, { value: { theme:'b', notes:'remote' }, conflicts: [] })
})
