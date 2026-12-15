import assert from 'node:assert/strict'
import { test } from 'node:test'
import { appendHistory, backupPatch, captureBackup, differences, makeBackup, parseBackup } from '../../src/sync/backupFormat.ts'
const storage=(data:Record<string,unknown>)=>({getItem:(key:string)=>Object.hasOwn(data,key)?JSON.stringify(data[key]):null})
test('legacy import skips arbitrary keys, sync metadata, tokens and caches',()=>{
 const parsed=parseBackup({'startpage-settings':JSON.stringify({theme:'nord',apiKey:'secret',connectors:{gmail:{token:'secret'}}}),'cloud-sync-state-v1':'poison','neko-gmail-last-emails':'cache','unrelated':'value'})
 assert.deepEqual(parsed.backup.data,{settings:{theme:'nord'}})
 assert.equal(parsed.ignoredKeys.length,3)
 const patch=backupPatch(parsed.backup,storage({'startpage-settings':{theme:'carbon',connectors:{gmail:{enabled:true}}}}))
 assert.deepEqual(JSON.parse(patch.get('startpage-settings')!),{theme:'nord',connectors:{gmail:{enabled:true}}})
 assert.equal(patch.has('cloud-sync-state-v1'),false)
})
test('new backup round trip includes supported private optional content',()=>{
 const record=captureBackup(storage({'startpage-settings':{theme:'nord'},'neko-scratchpad':'note','neko_startup_sites':[{url:'https://example.com'}]}),'manual')
 assert.deepEqual(parseBackup(JSON.parse(JSON.stringify(record))).backup,record)
})
test('unknown or invalid backup rejected before any write',()=>{
 assert.throws(()=>parseBackup({format:'other'}))
 assert.throws(()=>parseBackup({'startpage-settings':'{invalid'}))
 assert.throws(()=>makeBackup({settings:{apiKey:'secret'}},'manual'))
})
test('partial restore does not erase unrelated groups',()=>{
 const record=makeBackup({notes:'restored'},'legacy','partial')
 const patch=backupPatch(record,storage({'startpage-bookmarks':[]}))
 assert.deepEqual([...patch.keys()],['neko-scratchpad'])
})
test('old recovery record converts to a supported partial backup',()=>{
 const result=parseBackup({at:'2026-12-11T00:00:00Z',before:{},local:{settings:{theme:'nord'}}})
 assert.equal(result.backup.coverage,'partial')
 assert.deepEqual(result.backup.data,{settings:{theme:'nord'}})
})
test('history retains newest ten distinct snapshots',()=>{
 let history:ReturnType<typeof makeBackup>[]=[]
 for(let i=0;i<12;i++)history=appendHistory(history,makeBackup({notes:String(i)},'before-import'))
 assert.equal(history.length,10)
 assert.equal(history[0].data.notes,'11')
 assert.equal(history[9].data.notes,'2')
 assert.deepEqual(appendHistory(history,makeBackup({notes:'11'},'before-cloud-sync')),history)
})
test('difference review identifies deleted bookmarks',()=>{
 assert.deepEqual(differences({links:{a:'A',b:'B'}},{links:{a:'A'}}),[{path:'links / b',kind:'removed'}])
})

test('full supported snapshot preserves groups not present at capture time',()=>{
 const record=captureBackup(storage({'startpage-settings':{theme:'nord'}}),'before-import')
 assert.equal(record.coverage,'full')
 const patch=backupPatch(record,storage({'neko-scratchpad':'created later','neko-bg-image':'local image','startpage-settings':{theme:'carbon'}}))
 assert.deepEqual([...patch.keys()],['startpage-settings'])
 assert.equal(JSON.parse(patch.get('startpage-settings')!).theme,'nord')
})

test('optional icon backup preserves only validated Quick Link origins and v2 format',()=>{
 const record=captureBackup(storage({'startpage-bookmarks':[{id:'c',name:'Dev',bookmarks:[{id:'a',title:'A',url:'https://example.com/a'}]}]}),'manual')
 const dataUrl='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABA'
 const entry={origin:'https://example.com',dataUrl,sha256:'a'.repeat(64),updatedAt:1}
 const withIcons={...record,favicons:[entry]}
 assert.deepEqual(parseBackup(withIcons).backup,withIcons)
 assert.throws(()=>parseBackup({...record,favicons:[{...entry,origin:'https://unrelated.com'}]}))
 assert.throws(()=>parseBackup({...record,favicons:[entry,entry]}))
 assert.throws(()=>parseBackup({...record,favicons:[{...entry,dataUrl:'data:image/svg+xml;base64,AAAA'}]}))
 assert.throws(()=>parseBackup({...record,favicons:[{...entry,dataUrl:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB'}]}))
 assert.equal(backupPatch(withIcons,storage({})).has('favicons'),false)
})
