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
