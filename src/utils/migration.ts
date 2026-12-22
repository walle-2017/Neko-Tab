import {captureBackup,backupPatch,ALL_BACKUP_SCOPE,parseBackupIcons} from '../sync/backupFormat.ts'
import type {BackupRecord} from '../sync/backupFormat.ts'
import {listRecovery,HISTORY_KEY} from '../sync/recoveryStore.ts'
import {parseMigration,parseMigrationAI,restoredBinding} from '../sync/migrationFormat.ts'
import type {MigrationRecord,MigrationMode} from '../sync/migrationFormat.ts'
import {encryptMigration,decryptMigration} from '../sync/migrationCrypto.ts'
import {getSyncState,saveSyncState,withConfigLock,verifyMigratedBinding,STATE_KEY} from '../sync/session.ts'
import {redirectURL,forgetDriveToken} from '../sync/auth.ts'
import {readSnapshot} from '../sync/snapshot.ts'
import {equal,isObject} from '../sync/merge.ts'
import type {JsonObject} from '../sync/merge.ts'
import {quickLinkOrigins,validateRasterIcon} from '../sync/faviconAsset.ts'
import {readIcon,insertMissingIcons} from './faviconCache.ts'
import type {FaviconEntry} from './faviconCache.ts'

export interface MigrationOptions {icons:boolean;ai:boolean;google:boolean;binding:boolean;history:boolean}
const AI_KEYS=['ai-providers','ai-active-provider'] as const
const SETTINGS='startpage-settings'
function download(record:unknown){
  const url=URL.createObjectURL(new Blob([JSON.stringify(record)],{type:'application/json'}))
  const a=document.createElement('a');a.href=url;a.download='neko-tab-migration-'+new Date().toISOString().slice(0,10)+'.json'
  document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)
}
export async function exportMigration(password:string,options:MigrationOptions):Promise<void>{
  await withConfigLock(async()=>{
    const backup=captureBackup(localStorage,'manual')
    const payload:MigrationRecord={schemaVersion:1,backup}
    if(options.icons){
      const icons:FaviconEntry[]=[]
      for(const origin of quickLinkOrigins(backup.data)){
        const entry=await readIcon(origin)
        if(entry){try{await validateRasterIcon(entry);icons.push(entry)}catch{/* omit damaged icon */}}
      }
      backup.favicons=parseBackupIcons(icons,backup.data)
    }
    if(options.ai){
      const stored=await chrome.storage.local.get([...AI_KEYS])
      payload.ai=parseMigrationAI({providers:stored[AI_KEYS[0]]??[],active:stored[AI_KEYS[1]]??null})
    }
    if(options.google){
      const settings=JSON.parse(localStorage.getItem(SETTINGS)??'{}')
      payload.google=settings.connectors??{}
    }
    if(options.binding){const state=getSyncState();if(state)payload.binding=state}
    if(options.google||options.binding)payload.sourceRedirect=redirectURL()
    if(options.history)payload.history=await listRecovery()
    // Strict projection excludes tokens, arbitrary storage keys and operational flags.
    const clean=parseMigration(payload)
    download(await encryptMigration(clean,password))
  })
}
export async function readMigrationFile(text:string,password:string):Promise<MigrationRecord>{
  const record=parseMigration(await decryptMigration(JSON.parse(text),password))
  for(const entry of record.backup.favicons??[])await validateRasterIcon(entry)
  // Historical entries are configuration-only; never import secrets or cache assets from history.
  if(record.history)record.history=record.history.map(({favicons:_,...item})=>item)
  return record
}
export function previewMigration(record:MigrationRecord){
  return {current:readSnapshot(localStorage,ALL_BACKUP_SCOPE),bindingRaw:localStorage.getItem(STATE_KEY),settingsRaw:localStorage.getItem(SETTINGS),redirectChanged:!!record.sourceRedirect&&record.sourceRedirect!==redirectURL()}
}
type Preview=ReturnType<typeof previewMigration>
/** Explicitly approved local restore. No cloud mutations; pause before any writes.
 * Existing linked installations cannot import a different historical binding.
 * Chrome storage and localStorage rollback is best effort, not crash-atomic. */
export async function restoreMigration(record:MigrationRecord,expected:Preview,mode:MigrationMode):Promise<void>{
  const clean=parseMigration(record)
  await withConfigLock(async()=>{
    const matches=()=>equal(readSnapshot(localStorage,ALL_BACKUP_SCOPE),expected.current)&&localStorage.getItem(STATE_KEY)===expected.bindingRaw&&localStorage.getItem(SETTINGS)===expected.settingsRaw
    if(!matches())throw new Error('Local configuration changed. Review the migration again.')
    const old=getSyncState()
    if(old&&clean.binding)throw new Error('This installation already has a Drive binding. Use a fresh installation to restore a migration binding; existing baseline is protected.')
    const patch=backupPatch(clean.backup,localStorage)
    if(clean.google){
      const raw=JSON.parse(patch.get(SETTINGS)??localStorage.getItem(SETTINGS)??'{}') as JsonObject
      const existing=isObject(raw.connectors)?raw.connectors:{}
      raw.connectors={...existing,...clean.google}
      patch.set(SETTINGS,JSON.stringify(raw))
    }
    const before=new Map([...patch].map(([k])=>[k,localStorage.getItem(k)]))
    const icons=parseBackupIcons(clean.backup.favicons??[],clean.backup.data)
    for(const entry of icons)await validateRasterIcon(entry)
    const keys=[...AI_KEYS,HISTORY_KEY]
    const previous=await chrome.storage.local.get(keys)
    const history=await listRecovery()
    const recovery=captureBackup(localStorage,'before-import')
    const candidates=[recovery,...history,...(clean.history??[])].sort((a,b)=>b.createdAt.localeCompare(a.createdAt))
    const seen=new Set<string>(),merged:BackupRecord[]=[]
    for(const item of candidates){
      if(seen.has(item.id)||merged.some(x=>equal(x.data,item.data)))continue
      seen.add(item.id)
      const {favicons:_,...safe}=item
      merged.push(safe)
      if(merged.length===10)break
    }
    const changes:Record<string,unknown>={[HISTORY_KEY]:merged}
    if(clean.ai){changes[AI_KEYS[0]]=clean.ai.providers;changes[AI_KEYS[1]]=clean.ai.active}
    await insertMissingIcons(icons)
    if(!matches()||[...before].some(([k,v])=>localStorage.getItem(k)!==v))throw new Error('Local configuration changed. Review again. Added icon cache entries are retained.')
    const currentStorage=await chrome.storage.local.get(keys)
    if(JSON.stringify(currentStorage)!==JSON.stringify(previous)||!matches())throw new Error('Local credentials or configuration changed. Review again.')
    const next=clean.binding?restoredBinding(clean.binding,mode,clean.sourceRedirect):old?{...old,restorePending:true,lastResult:{status:'waiting' as const,message:'Local configuration restored. Review synchronization before resuming.',at:new Date().toISOString()}}:null
    // Keep migration state persisted before any asynchronous storage operation.
    try{
      if(next)saveSyncState(next)
      await chrome.storage.local.set(changes)
      if(!equal(readSnapshot(localStorage,ALL_BACKUP_SCOPE),expected.current)||[...before].some(([k,v])=>localStorage.getItem(k)!==v))throw new Error('Local configuration changed during migration')
      for(const [k,v] of patch)localStorage.setItem(k,v)
      forgetDriveToken()
    }catch(error){
      try{
        for(const [k,v] of before){if(v===null)localStorage.removeItem(k);else localStorage.setItem(k,v)}
        const rollback=Object.fromEntries(keys.filter(k=>Object.hasOwn(previous,k)).map(k=>[k,previous[k]]))
        if(Object.keys(rollback).length)await chrome.storage.local.set(rollback)
        await chrome.storage.local.remove(keys.filter(k=>!Object.hasOwn(previous,k)))
        saveSyncState(old)
      }catch{throw new Error('Migration rollback incomplete. Sync remains paused; keep the encrypted backup and review local data.')}
      throw error
    }
  })
  // Attempt a silent read-only check after releasing the lock. A failed authorization
  // leaves the imported binding intact and blocks every sync until verified.
  if(clean.binding)await verifyMigratedBinding()
  window.location.reload()
}
