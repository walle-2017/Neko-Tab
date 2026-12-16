import {safeRedirect} from './oauthCallback.ts'
import {parseBackup,ALL_BACKUP_SCOPE} from './backupFormat.ts'
import type {BackupRecord} from './backupFormat.ts'
import {buildStoragePatch} from './restore.ts'
import {isObject} from './merge.ts'
import type {JsonObject,Value} from './merge.ts'
import type {SyncState} from './session.ts'
import type {SyncScope} from './snapshot.ts'
import type {AIProvider,AIProviderConfig} from '../types.ts'

export type MigrationMode='reinstall'|'new-device'
export interface MigrationAI {providers:AIProviderConfig[];active:AIProvider|null}
export interface MigrationRecord {
  schemaVersion:1
  backup:BackupRecord
  ai?:MigrationAI
  binding?:SyncState
  google?:JsonObject
  sourceRedirect?:string
  history?:BackupRecord[]
}
const providerIds=new Set(['openai','anthropic','gemini','custom'])
const obj=(v:unknown):JsonObject=>{if(!isObject(v as Value))throw new Error('Invalid migration data');return v as JsonObject}
const str=(v:unknown,max=256):string=>{if(typeof v!=='string'||v.length>max||/[\x00-\x1f\x7f]/.test(v))throw new Error('Invalid migration field');return v}
const flag=(v:unknown):boolean=>{if(typeof v!=='boolean')throw new Error('Invalid migration flag');return v}
const id=(v:unknown):string=>{const s=str(v,200);if(!/^[a-zA-Z0-9_-]+$/.test(s))throw new Error('Invalid migration ID');return s}
function scope(v:unknown):SyncScope{
  const x=obj(v)
  return {background:flag(x.background),scratchpad:flag(x.scratchpad),...(x.appearance!==undefined?{appearance:flag(x.appearance)}:{})}
}
export function parseMigrationAI(raw:unknown):MigrationAI{
  const x=obj(raw)
  if(!Array.isArray(x.providers)||x.providers.length>4)throw new Error('Invalid AI provider list')
  const seen=new Set<string>()
  const providers=x.providers.map(v=>{
    const p=obj(v),provider=str(p.provider) as AIProvider
    if(!providerIds.has(provider)||seen.has(provider))throw new Error('Invalid or duplicate AI provider')
    seen.add(provider)
    const apiKey=str(p.apiKey,8192)
    if(!apiKey.trim())throw new Error('Missing AI API key')
    const out:AIProviderConfig={provider,name:str(p.name,120),apiKey}
    if(p.model!==undefined)out.model=str(p.model,256)
    if(p.baseUrl!==undefined){
      const base=str(p.baseUrl,2048)
      if(base){
        let url:URL
        try{url=new URL(base)}catch{throw new Error('Invalid AI provider endpoint')}
        if(url.username||url.password||url.hash||url.search||(url.protocol!=='https:'&&!(url.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(url.hostname))))throw new Error('Unsafe AI provider endpoint')
        const hosts:Partial<Record<AIProvider,string>>={openai:'api.openai.com',anthropic:'api.anthropic.com',gemini:'generativelanguage.googleapis.com'}
        if(hosts[provider]&&(url.protocol!=='https:'||url.hostname!==hosts[provider]||url.port))throw new Error('Unexpected built-in AI provider endpoint')
      }
      out.baseUrl=base
    }
    return out
  })
  const active=x.active===null?null:str(x.active) as AIProvider
  if(active!==null&&!seen.has(active))throw new Error('Active AI provider is missing')
  return {providers,active}
}
export function parseMigrationBinding(raw:unknown):SyncState{
  const x=obj(raw)
  const webClientId=str(x.webClientId,512)
  if(webClientId&&!/^[a-zA-Z0-9-]+\.apps\.googleusercontent\.com$/.test(webClientId))throw new Error('Invalid OAuth client ID')
  const folderId=x.folderId===null?null:id(x.folderId)
  let baseline:SyncState['baseline']=null
  if(x.baseline!==null){
    const b=obj(x.baseline)
    const local=obj(b.local)
    const baselineScope=scope(b.scope)
    buildStoragePatch(local,{getItem:()=>null},ALL_BACKUP_SCOPE)
    if(!folderId)throw new Error('Baseline requires a Drive folder')
    baseline={revisionId:id(b.revisionId),scope:baselineScope,local}
  }
  const lastSynced=x.lastSynced===null?null:str(x.lastSynced,64)
  if(lastSynced!==null&&!Number.isFinite(Date.parse(lastSynced)))throw new Error('Invalid last sync date')
  // Do not accept imported operational status, token fields or arbitrary storage keys.
  return {accountId:str(x.accountId,256),accountLabel:str(x.accountLabel,512),folderId,deviceId:id(x.deviceId),webClientId,scope:scope(x.scope),auto:flag(x.auto),baseline,lastSynced,
    restorePending:x.restorePending===true||x.migrationPending===true||(isObject(x.lastResult)&&x.lastResult.status==='waiting'),
    ...(x.dedupAssets!==undefined?{dedupAssets:flag(x.dedupAssets)}:{}),...(x.syncFavicons!==undefined?{syncFavicons:flag(x.syncFavicons)}:{})}
}
export function parseGoogleConfig(raw:unknown):JsonObject{
  const x=obj(raw),out:JsonObject={}
  if(x['google-calendar']!==undefined){
    const c=obj(x['google-calendar'])
    const lookahead=c.lookahead??4320
    if(typeof lookahead!=='number'||!Number.isInteger(lookahead)||lookahead<1||lookahead>14400)throw new Error('Invalid calendar lookahead')
    out['google-calendar']={enabled:flag(c.enabled??false),lookahead}
  }
  if(x.gmail!==undefined){
    const g=obj(x.gmail)
    out.gmail={enabled:flag(g.enabled??false),showAISummary:flag(g.showAISummary??true)}
  }
  return out
}
export function parseMigration(raw:unknown):MigrationRecord{
  const x=obj(raw)
  if(x.schemaVersion!==1)throw new Error('Unsupported migration payload')
  const result:MigrationRecord={schemaVersion:1,backup:parseBackup(x.backup).backup}
  if(x.ai!==undefined)result.ai=parseMigrationAI(x.ai)
  if(x.binding!==undefined){
    result.binding=parseMigrationBinding(x.binding)
    if(!result.binding.accountId)throw new Error('Missing Google account ID')
  }
  if(x.google!==undefined)result.google=parseGoogleConfig(x.google)
  if(x.sourceRedirect!==undefined){const redirect=safeRedirect(x.sourceRedirect);if(redirect)result.sourceRedirect=redirect}
  if(x.history!==undefined){
    if(!Array.isArray(x.history)||x.history.length>10)throw new Error('Invalid recovery history')
    result.history=x.history.map(v=>parseBackup(v).backup)
  }
  return result
}
export function restoredBinding(binding:SyncState,mode:MigrationMode,sourceRedirect?:string):SyncState{
  return {...binding,deviceId:mode==='new-device'?crypto.randomUUID():binding.deviceId,restorePending:true,migrationPending:true,
    migrationReviewRequired:!!binding.restorePending,migrationSourceRedirect:safeRedirect(sourceRedirect)||undefined,
    lastResult:{status:'waiting',message:'Restored binding awaits read-only verification.',at:new Date().toISOString()}}
}
