import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildStoragePatch } from '../../src/sync/restore.ts'
import { readSnapshot } from '../../src/sync/snapshot.ts'
import type { JsonObject } from '../../src/sync/merge.ts'

const storage = (data: Record<string,unknown>) => ({ getItem(key:string) { return Object.hasOwn(data,key) ? JSON.stringify(data[key]) : null } })
test('round trip retains supported settings, bookmark order and IDs', () => {
  const original = storage({
    'startpage-settings': { theme:'nord', rssFeeds: [{ id:'rss',name:'Feed',url:'https://example.test',enabled:true,maxItems:5 }] },
    'startpage-bookmarks': [{id:'c',name:'Dev',bookmarks:[{id:'b',title:'B',url:'https://b.test'},{id:'a',title:'A',url:'https://a.test'}]}],
    'neko-aliases': [{ key:'gh',url:'https://github.com' }], 'blocked-sites': ['example.test']
  })
  const snapshot = readSnapshot(original)
  const patch = buildStoragePatch(snapshot, storage({}))
  assert.deepEqual(readSnapshot({ getItem: key => patch.get(key) ?? null }), snapshot)
  assert.deepEqual(JSON.parse(patch.get('startpage-bookmarks')!), JSON.parse(original.getItem('startpage-bookmarks')!))
})
test('local connector configuration and secrets remain untouched', () => {
  const patch = buildStoragePatch({ settings:{ theme:'nord' } }, storage({'startpage-settings':{theme:'paper',connectors:{gmail:{enabled:true}},deviceSpecific:'keep'}}))
  assert.deepEqual(JSON.parse(patch.get('startpage-settings')!), {theme:'nord',connectors:{gmail:{enabled:true}},deviceSpecific:'keep'})
  assert.equal(patch.has('ai-providers'),false)
})
test('disabled groups and absent groups do not write or erase local data', () => {
  const patch = buildStoragePatch({ settings:{theme:'nord'},notes:'cloud',background:'image' }, storage({}))
  assert.deepEqual([...patch.keys()], ['startpage-settings'])
})
test('unexpected fields are rejected before applying any changes', () => {
  assert.throws(() => buildStoragePatch({settings:{theme:'nord', apiKey:'secret'}}, storage({})), /schema/)
  assert.throws(() => buildStoragePatch({'ai-providers':[]}, storage({})), /Unknown/)
})
test('invalid merged book relationships cannot remove or resurrect items silently', () => {
  const snapshot: JsonObject = {
    quickLinks: { categories:{c:{name:'Dev'}},bookmarks:{a:{categoryId:'deleted',title:'A',url:'https://a.test'}},categoryOrder:['c'],bookmarkOrder:{c:[]} }
  }
  assert.throws(() => buildStoragePatch(snapshot, storage({})), /missing category/)
})
