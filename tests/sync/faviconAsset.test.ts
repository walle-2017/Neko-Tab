import { test } from 'node:test'
import assert from 'node:assert/strict'
import { quickLinkOrigins, isIconEntry, decodeIconBatch, missingIconEntries } from '../../src/sync/faviconAsset.ts'
import { iconHash } from '../../src/utils/faviconCache.ts'
import { faviconOrigin, canFetchIcon } from '../../src/utils/favicon.ts'

test('only configured Quick Link origins; no paths, history or invalid schemes',()=>{
  assert.deepEqual([...quickLinkOrigins({quickLinks:{bookmarks:{a:{url:'https://example.com/a?private=1'},b:{url:'https://example.com/b'},c:{url:'javascript:alert(1)'},d:{url:'https://user:pass@example.com'}}},aliases:{items:{x:{url:'https://elsewhere.com'}}}})],['https://example.com'])
  assert.equal(faviconOrigin('file:///secret'),null)
  for (const origin of ['http://localhost','https://127.0.0.1','https://192.168.0.1','https://host.internal','https://example.com:8443']) assert.equal(canFetchIcon(origin),false)
  assert.equal(canFetchIcon('https://example.com'),true)
})
test('validate bundle format and checksum; do not upload duplicate origins',async()=>{
  const dataUrl='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB'
  const entry={origin:'https://example.com',dataUrl,sha256:await iconHash(dataUrl),updatedAt:1}
  assert.equal(isIconEntry(entry),true)
  assert.equal(isIconEntry({...entry,dataUrl:'data:image/svg+xml;base64,AAAA'}),false)
  assert.deepEqual(await decodeIconBatch({format:'neko-tab-favicons',schemaVersion:1,entries:[entry]}),[entry])
  await assert.rejects(decodeIconBatch({format:'neko-tab-favicons',schemaVersion:1,entries:[{...entry,sha256:'0'.repeat(64)}]}))
  assert.deepEqual(missingIconEntries([entry,entry],new Set()),[entry])
  assert.deepEqual(missingIconEntries([entry],new Set([entry.origin])),[])
})
