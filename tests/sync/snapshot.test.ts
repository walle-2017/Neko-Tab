import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readSnapshot, normalizeBookmarks } from '../../src/sync/snapshot.ts'
import { merge } from '../../src/sync/merge.ts'
import type { Json } from '../../src/sync/merge.ts'

const storage = (data: Record<string, unknown>) => ({
  getItem(key: string) { return Object.hasOwn(data, key) ? JSON.stringify(data[key]) : null }
})
test('explicit allowlist excludes credentials and cached records', () => {
  const result = readSnapshot(storage({
    'startpage-settings': { theme: 'nord', apiKey: 'secret', connectors: { gmail: { token: 'secret' } } },
    'ai-providers': [{ apiKey: 'secret' }], 'neko-gmail-last-emails': ['secret'],
    'neko-recent': ['secret'], 'pomodoro-state': { task: 'secret' }
  }))
  assert.deepEqual(result, { settings: { theme: 'nord' } })
})
test('private content defaults off and must be opted in', () => {
  const source = storage({ 'neko-bg-image': 'image', 'neko-scratchpad': 'notes', 'neko-journal': { '2026-12-11': 'entry' } })
  assert.deepEqual(readSnapshot(source), {})
  assert.deepEqual(readSnapshot(source, { background: true, scratchpad: true }), {
    background: 'image', notes: 'notes', journal: { '2026-12-11': 'entry' }
  })
})
test('bookmark fields and category membership use stable IDs', () => {
  const base: Json = [{ id: 'c', name: 'Dev', bookmarks: [{ id: 'a', title: 'A', url: 'https://a.test' }, { id: 'b', title: 'B', url: 'https://b.test' }] }]
  const local: Json = structuredClone(base)
  const remote: Json = structuredClone(base)
  local[0].bookmarks[0].title = 'Updated A'
  remote[0].bookmarks[1].url = 'https://new.test'
  const result = merge(normalizeBookmarks(base), normalizeBookmarks(local), normalizeBookmarks(remote))
  assert.equal(result.conflicts.length, 0)
  assert.deepEqual(result.value, normalizeBookmarks([{ id: 'c', name: 'Dev', bookmarks: [{ id: 'a', title: 'Updated A', url: 'https://a.test' }, { id: 'b', title: 'B', url: 'https://new.test' }] }]))
})
test('malformed configuration is rejected, not interpreted as deletion', () => {
  assert.throws(() => readSnapshot(storage({ 'startpage-bookmarks': { invalid: true } })))
  assert.throws(() => readSnapshot(storage({ 'startpage-settings': { theme: { token: 'secret' } } })))
})
test('duplicate bookmark IDs are rejected', () => {
  assert.throws(() => normalizeBookmarks([{ id:'c', name:'Dev', bookmarks:[{id:'a',title:'A',url:'a'},{id:'a',title:'B',url:'b'}] }]))
})
