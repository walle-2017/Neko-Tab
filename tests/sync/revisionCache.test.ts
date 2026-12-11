import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readRevisionSet } from '../../src/sync/revisionCache.ts'
const revision=(id:string)=>({format:'neko-tab-cloud-sync',schemaVersion:1,revisionId:id,parents:[],deviceId:'d',updatedAt:'2026-12-11T00:00:00Z',data:{}})
const file=(id:string,version='1')=>({id,name:id,version,md5Checksum:'abc',appProperties:{revisionId:id}})
test('unchanged revision bodies are reused, new and modified bodies downloaded',async()=>{
 const first=await readRevisionSet([file('a'),file('b')],[],async id=>revision(id))
 assert.equal(first.downloaded,2)
 const second=await readRevisionSet([file('a'),file('b','2'),file('c')],first.cache,async id=>revision(id))
 assert.equal(second.downloaded,2)
 assert.equal(second.revisions.length,3)
})
test('deleted files are never revived from cache',async()=>{
 const first=await readRevisionSet([file('a'),file('b')],[],async id=>revision(id))
 const second=await readRevisionSet([file('a')],first.cache,async()=>{throw new Error('unexpected request')})
 assert.equal(second.downloaded,0)
 assert.deepEqual(second.revisions.map(r=>r.revisionId),['a'])
})
test('missing checksum forces read and metadata mismatch fails',async()=>{
 const first=await readRevisionSet([file('a')],[],async id=>revision(id))
 assert.equal((await readRevisionSet([{id:'a',name:'a'}],first.cache,async id=>revision(id))).downloaded,1)
 await assert.rejects(readRevisionSet([file('a')],[],async()=>revision('b')),/does not match/)
})
