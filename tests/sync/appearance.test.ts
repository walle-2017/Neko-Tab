import assert from 'node:assert/strict'
import {test} from 'node:test'
import {readSnapshot} from '../../src/sync/snapshot.ts'
import {buildStoragePatch} from '../../src/sync/restore.ts'
import {planSync} from '../../src/sync/engine.ts'
import {captureBackup,parseBackup} from '../../src/sync/backupFormat.ts'
import {merge} from '../../src/sync/merge.ts'
const colors={bgPrimary:'#ffffff',bgSecondary:'#eeeeee',bgTertiary:'#dddddd',textPrimary:'#000000',textSecondary:'#333333',accent:'#112233',accentHover:'#223344',border:'#cccccc',error:'#ff0000'}
const settings={theme:'custom-a',font:'Victor Mono',customThemes:[{id:'custom-a',name:'Light',isLight:true,colors}],fontWeight:600,textColors:{primary:'#123456',secondary:null}}
const storage=(s:unknown)=>({getItem:(key:string)=>key==='startpage-settings'?JSON.stringify(s):null})
const scope={background:false,scratchpad:false}
test('legacy cloud mode excludes new fields and preserves local selection on matching fallback',()=>{
 const data=readSnapshot(storage(settings),scope)
 assert.deepEqual(data,{settings:{theme:'paper',font:'JetBrains Mono'}})
 const patch=buildStoragePatch(data,storage(settings),scope)
 assert.deepEqual(JSON.parse(patch.get('startpage-settings')!),settings)
})
test('extended appearance round trips in cloud and backups',()=>{
 const data=readSnapshot(storage(settings),{...scope,appearance:true})
 const patch=buildStoragePatch(data,storage({}),{...scope,appearance:true})
 assert.deepEqual(JSON.parse(patch.get('startpage-settings')!),settings)
 assert.deepEqual(parseBackup(captureBackup(storage(settings),'manual')).backup.data,data)
})
test('invalid theme colors fail closed',()=>{
 assert.throws(()=>readSnapshot(storage({...settings,customThemes:[{...settings.customThemes[0],colors:{...colors,accent:'url(https://example.com)'}}]}),{...scope,appearance:true}))
})
test('extended cloud revision requires opt-in before planning writes',()=>{
 const data=readSnapshot(storage(settings),{...scope,appearance:true})
 const revision={format:'neko-tab-cloud-sync',schemaVersion:1,revisionId:'a',parents:[],deviceId:'d',updatedAt:'2026-12-15T00:00:00Z',data}
 assert.throws(()=>planSync({revisions:[revision],baseline:null,local:{},scope}),/extended appearance/)
})
test('independent custom theme edits merge by stable ID',()=>{
 const a={customThemes:{a:{name:'A'},b:{name:'B'}}}
 assert.deepEqual(merge(a,{customThemes:{a:{name:'A1'},b:{name:'B'}}},{customThemes:{a:{name:'A'},b:{name:'B1'}}}).value,{customThemes:{a:{name:'A1'},b:{name:'B1'}}})
})
