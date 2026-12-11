import assert from 'node:assert/strict'
import { test } from 'node:test'
import { backgroundHash, encodeCloudRevision, decodeCloudRevision, verifyBackgroundAsset } from '../../src/sync/backgroundAsset.ts'
import { parseRevision, RevisionGraph } from '../../src/sync/revisions.ts'
import { readRevisionSet } from '../../src/sync/revisionCache.ts'
const base = {format:'neko-tab-cloud-sync',schemaVersion:1,revisionId:'r1',parents:[],deviceId:'device',updatedAt:'2026-12-11T00:00:00Z',data:{background:'data:image/png;base64,example',settings:{theme:'dark'}}} as const
const revision = () => parseRevision({...base,parents:[]})
test('disabled dedup preserves legacy format and does not create assets',async()=>{
 const v=revision()
 assert.deepEqual(await encodeCloudRevision(v,false,async()=>{throw Error('unexpected asset write')}),v)
})
test('dedup creates reference without inlining background and hydrates legacy-compatible logical data',async()=>{
 const v=revision()
 const hash=await backgroundHash(String(v.data.background))
 let calls=0
 const wire=await encodeCloudRevision(v,true,async(value,digest)=>{calls++;assert.equal(value,v.data.background);assert.equal(digest,hash);return 'file_1'})
 assert.equal(wire.schemaVersion,2)
 assert.equal(Object.hasOwn(wire.data as object,'background'),false)
 assert.equal(calls,1)
 assert.deepEqual(await decodeCloudRevision(wire,async ref=>{assert.equal(ref.sha256,hash);return String(v.data.background)}),v)
 assert.deepEqual(await decodeCloudRevision(v,async()=>{throw Error('unexpected asset read')}),v)
})
test('altered asset is rejected and never becomes configuration',async()=>{
 const v=revision(),hash=await backgroundHash(String(v.data.background))
 const wire=await encodeCloudRevision(v,true,async()=> 'file_1')
 await assert.rejects(decodeCloudRevision(wire,async()=> 'tampered'),/checksum/)
 await assert.rejects(verifyBackgroundAsset({format:'neko-tab-background',schemaVersion:1,sha256:hash,value:'tampered'},hash),/checksum/)
})
test('mixed legacy and hydrated revisions retain old baseline ancestry',async()=>{
 const v=revision()
 const child={...v,revisionId:'r2',parents:['r1']}
 const wire=await encodeCloudRevision(child,true,async()=> 'file_1')
 const graph=new RevisionGraph([v,await decodeCloudRevision(wire,async()=>String(v.data.background))])
 assert.deepEqual(graph.heads(),['r2'])
 assert.equal(graph.ancestors('r2').has('r1'),true)
})
test('asset-bearing revisions bypass persisted body cache',async()=>{
 const v=revision(), file={id:'file_1',name:'r1.json',version:'1',md5Checksum:'checksum',appProperties:{wireSchema:'2'}}
 let calls=0
 await readRevisionSet([file],[{id:file.id,stamp:'1:checksum',revision:v}],async()=>{calls++;return v})
 assert.equal(calls,1)
})
