import assert from 'node:assert/strict'
import {test} from 'node:test'
import {encryptMigration,decryptMigration} from '../../src/sync/migrationCrypto.ts'
import {parseMigration,parseMigrationAI,parseMigrationBinding,restoredBinding} from '../../src/sync/migrationFormat.ts'
import {makeBackup,parseBackup} from '../../src/sync/backupFormat.ts'
const password='correct-horse-battery-staple'
const binding={accountId:'account-1',accountLabel:'User',folderId:'folder-1',deviceId:'device-1',webClientId:'test.apps.googleusercontent.com',scope:{background:false,scratchpad:false},auto:true,baseline:{revisionId:'rev-1',scope:{background:false,scratchpad:false},local:{settings:{theme:'carbon'}}},lastSynced:'2026-12-15T00:00:00.000Z'}
const ai={providers:[{provider:'custom',name:'Custom',apiKey:'TEST_SECRET_123',baseUrl:'https://example.com/v1',model:'test'}],active:'custom'}
test('encrypted migration roundtrip, fresh random salt/IV, wrong password and tamper rejection',async()=>{
 const payload={schemaVersion:1,backup:makeBackup({settings:{theme:'carbon'}},'manual'),ai,binding}
 const a=await encryptMigration(payload,password),b=await encryptMigration(payload,password)
 assert.notEqual(a.salt,b.salt);assert.notEqual(a.iv,b.iv)
 assert.ok(!JSON.stringify(a).includes(ai.providers[0].apiKey))
 assert.deepEqual(await decryptMigration(a,password),payload)
 await assert.rejects(()=>decryptMigration(a,'wrong-password-123'),/Incorrect migration password or damaged file/)
 await assert.rejects(()=>decryptMigration(a,'123456'),/Incorrect migration password or damaged file/)
 await assert.rejects(()=>encryptMigration(payload,'123456'),/12–1024/)
 await assert.rejects(()=>decryptMigration(a,''),/Enter a backup password/)
 const altered={...a,ciphertext:(a.ciphertext[0]==='A'?'B':'A')+a.ciphertext.slice(1)}
 await assert.rejects(()=>decryptMigration(altered,password))
 await assert.rejects(()=>decryptMigration({...a,iterations:999999999},password))
})
test('strict migration format excludes unknown fields, OAuth token, operational flags',()=>{
 const backup=makeBackup({settings:{theme:'carbon'}},'manual')
 const clean=parseMigration({schemaVersion:1,backup,ai:{...ai,token:'secret'},binding:{...binding,accessToken:'secret',lastResult:{status:'success'}},google:{gmail:{enabled:true,showAISummary:false,token:'secret'}},other:'secret'})
 assert.ok(!JSON.stringify(clean).includes('"secret"'))
 assert.deepEqual(clean.binding?.baseline,binding.baseline)
 assert.equal(clean.ai?.providers[0].apiKey,ai.providers[0].apiKey)
 assert.equal(Object.hasOwn(parseBackup(backup).backup,'ai'),false)
})
test('reject invalid credentials, unsafe endpoints and baseline',()=>{
 assert.throws(()=>parseMigrationAI({...ai,active:'gemini'}))
 assert.throws(()=>parseMigrationAI({...ai,providers:[{...ai.providers[0],baseUrl:'http://example.com/v1'}]}))
 assert.throws(()=>parseMigrationAI({...ai,providers:[{...ai.providers[0],baseUrl:'https://user:pass@example.com'}]}))
 assert.throws(()=>parseMigrationBinding({...binding,folderId:null}))
 assert.throws(()=>parseMigrationBinding({...binding,baseline:{...binding.baseline,local:{settings:{apiKey:'bad'}}}}))
})
test('restore mode preserves baseline, blocks synchronization pending verification and generates distinct device identity',()=>{
 const state=parseMigrationBinding(binding)
 const same=restoredBinding(state,'reinstall'),other=restoredBinding(state,'new-device')
 assert.equal(same.deviceId,binding.deviceId);assert.notEqual(other.deviceId,binding.deviceId)
 assert.deepEqual(same.baseline,binding.baseline);assert.deepEqual(other.baseline,binding.baseline)
 assert.equal(same.migrationPending,true);assert.equal(same.restorePending,true)
 assert.equal(other.auto,true)
})

test('migration retains a safe previous redirect for diagnostics without changing baseline',()=>{
 const state=parseMigrationBinding(binding)
 const old='https://old.chromiumapp.org/'
 assert.equal(restoredBinding(state,'reinstall',old).migrationSourceRedirect,old)
 assert.equal(restoredBinding(state,'reinstall',old+'#access_token=secret').migrationSourceRedirect,undefined)
 assert.deepEqual(restoredBinding(state,'new-device',old).baseline,binding.baseline)
})
