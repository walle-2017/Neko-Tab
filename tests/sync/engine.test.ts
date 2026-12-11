import assert from 'node:assert/strict'
import { test } from 'node:test'
import { planSync } from '../../src/sync/engine.ts'
import type { JsonObject } from '../../src/sync/merge.ts'
const scope = { background: false, scratchpad: false }
const revision = (id:string, parents:string[], data:JsonObject) => ({format:'neko-tab-cloud-sync',schemaVersion:1,revisionId:id,parents,deviceId:'device',updatedAt:'2026-12-11T00:00:00Z',data})
test('first sync with both existing prompts without writing', () => {
 const p = planSync({revisions:[revision('a',[],{settings:{theme:'nord'}})],baseline:null,local:{settings:{theme:'paper'}},scope})
 assert.equal(p.kind,'first-sync')
})
test('first sync cloud preference preserves disabled groups', () => {
 const p=planSync({revisions:[revision('a',[],{settings:{theme:'nord'},notes:'cloud'})],baseline:null,local:{settings:{theme:'paper'}},scope,mode:'remote'})
 assert.equal(p.kind,'ready')
 assert.deepEqual(p.data,{settings:{theme:'nord'},notes:'cloud'})
 assert.equal(p.publish,false)
})
test('independent local and remote field changes merge', () => {
 const base={settings:{theme:'carbon',clockFormat:'24h'}}
 const p=planSync({revisions:[revision('a',[],base),revision('b',['a'],{settings:{theme:'carbon',clockFormat:'12h'}})],baseline:{revisionId:'a',local:base,scope},local:{settings:{theme:'nord',clockFormat:'24h'}},scope})
 assert.equal(p.kind,'ready')
 assert.deepEqual(p.data,{settings:{theme:'nord',clockFormat:'12h'}})
 assert.equal(p.publish,true)
})
test('same field requires choice tied to remote heads', () => {
 const base={settings:{theme:'carbon'}}
 const input={revisions:[revision('a',[],base),revision('b',['a'],{settings:{theme:'nord'}})],baseline:{revisionId:'a',local:base,scope},local:{settings:{theme:'paper'}},scope}
 const p=planSync(input)
 assert.equal(p.kind,'conflict')
 assert.equal(p.conflicts.length,1)
 const ready=planSync({...input,choices:{[p.choicePrefix+JSON.stringify(p.conflicts[0].path)]:'remote'}})
 assert.equal(ready.kind,'ready')
 assert.deepEqual(ready.data,{settings:{theme:'nord'}})
})
test('disabled private data is retained remotely', () => {
 const data={settings:{theme:'nord'},notes:'private'}
 const p=planSync({revisions:[revision('a',[],data)],baseline:{revisionId:'a',local:{settings:{theme:'nord'}},scope},local:{settings:{theme:'paper'}},scope})
 assert.equal(p.kind,'ready')
 assert.deepEqual(p.data,{settings:{theme:'paper'},notes:'private'})
})
test('cloud disappearance cannot silently reinitialize', () => {
 assert.throws(()=>planSync({revisions:[],baseline:{revisionId:'a',local:{},scope},local:{},scope}),/disappeared/)
})
test('cloud credentials or unsupported fields fail closed', () => {
 assert.throws(()=>planSync({revisions:[revision('a',[],{settings:{apiKey:'secret'}})],baseline:null,local:{},scope}),/schema/)
})
test('two independent remote edits are joined with two parents', () => {
 const data={settings:{theme:'carbon',clockFormat:'24h'}}
 const p=planSync({revisions:[revision('base',[],data),revision('a',['base'],{settings:{theme:'nord',clockFormat:'24h'}}),revision('b',['base'],{settings:{theme:'carbon',clockFormat:'12h'}})],baseline:{revisionId:'base',local:data,scope},local:data,scope})
 assert.equal(p.kind,'ready')
 assert.deepEqual(p.parents,['a','b'])
 assert.deepEqual(p.data,{settings:{theme:'nord',clockFormat:'12h'}})
})

test('independent bookmark additions retain both new links and valid order', () => {
 const data = (ids:string[]):JsonObject => ({
  quickLinks:{categories:{c:{name:'Dev'}},bookmarks:Object.fromEntries(ids.map(id=>[id,{categoryId:'c',title:id,url:'https://'+id+'.test'}])),categoryOrder:['c'],bookmarkOrder:{c:ids}}
 })
 const base=data(['a'])
 const p=planSync({revisions:[revision('base',[],base),revision('remote',['base'],data(['a','c']))],baseline:{revisionId:'base',local:base,scope},local:data(['a','b']),scope})
 assert.equal(p.kind,'ready')
 assert.deepEqual(p.data,data(['a','b','c']))
})
test('delete versus edit resolution preserves membership and order', () => {
 const base:JsonObject={quickLinks:{categories:{c:{name:'Dev'}},bookmarks:{a:{categoryId:'c',title:'A',url:'https://a.test'}},categoryOrder:['c'],bookmarkOrder:{c:['a']}}}
 const local:JsonObject={quickLinks:{categories:{c:{name:'Dev'}},bookmarks:{},categoryOrder:['c'],bookmarkOrder:{c:[]}}}
 const remote=structuredClone(base)
 ;(remote.quickLinks as any).bookmarks.a.title='Edited'
 const input={revisions:[revision('base',[],base),revision('remote',['base'],remote)],baseline:{revisionId:'base',local:base,scope},local,scope}
 const p=planSync(input)
 assert.equal(p.kind,'conflict')
 const resolved=planSync({...input,choices:{[p.choicePrefix+JSON.stringify(p.conflicts[0].path)]:'remote'}})
 assert.equal(resolved.kind,'ready')
 assert.deepEqual(resolved.data,remote)
})

test('restored local data always prompts with existing baseline before any cloud write',()=>{
 const base={settings:{theme:'nord'},notes:'current'}
 const local={settings:{theme:'paper'}}
 const input={revisions:[revision('a',[],base)],baseline:{revisionId:'a',scope,local:{settings:{theme:'nord'}}},local,scope,afterRestore:true}
 const prompt=planSync(input)
 assert.equal(prompt.kind,'first-sync')
 assert.equal(prompt.afterRestore,true)
 const restored=planSync({...input,mode:'remote'})
 assert.equal(restored.kind,'ready')
 assert.equal(restored.publish,false)
 assert.deepEqual(restored.data,base)
 const published=planSync({...input,mode:'local'})
 assert.equal(published.kind,'ready')
 assert.equal(published.publish,true)
 assert.deepEqual(published.parents,['a'])
 assert.deepEqual(published.data,{settings:{theme:'paper'},notes:'current'})
})
test('restored data with empty cloud requires explicit confirmation',()=>{
 const input={revisions:[],baseline:null,local:{settings:{theme:'nord'}},scope,afterRestore:true}
 assert.equal(planSync(input).kind,'first-sync')
 assert.throws(()=>planSync({...input,mode:'remote'}),/No cloud/)
 assert.equal(planSync({...input,mode:'local'}).kind,'ready')
})
