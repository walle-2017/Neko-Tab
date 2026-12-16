import { equal } from './merge.ts'
import type { ConflictChoice, JsonObject } from './merge.ts'
import { planSync, makeRevision } from './engine.ts'
import type { FirstSyncMode, SyncBaseline, SyncPlan } from './engine.ts'
import { buildStoragePatch } from './restore.ts'
import { readSnapshot, DEFAULT_SCOPE } from './snapshot.ts'
import type { SyncScope } from './snapshot.ts'
import { GoogleDrive } from './providers/googleDrive.ts'
import { encodeCloudRevision } from './backgroundAsset.ts'
import { readCloudHistory } from './cloudHistory.ts'
import { RevisionGraph } from './revisions.ts'
import { saveRecovery } from './recoveryStore.ts'
import { driveToken, forgetDriveToken, redirectURL } from './auth.ts'
import { syncFaviconAssets } from './faviconAsset.ts'

export const STATE_KEY = 'cloud-sync-state-v1'
export const RECOVERY_KEY = 'cloud-sync-recovery-v1'
export interface SyncResultRecord { status: 'success' | 'error' | 'waiting'; message: string; authorizationRequired?: boolean; at: string }
export interface SyncState {
  accountId: string
  accountLabel: string
  folderId: string | null
  deviceId: string
  webClientId: string
  scope: SyncScope
  auto: boolean
  baseline: SyncBaseline | null
  lastSynced: string | null
  lastResult?: SyncResultRecord
  restorePending?: boolean
  migrationPending?: boolean
  migrationReviewRequired?: boolean
  migrationSourceRedirect?: string
  dedupAssets?: boolean
  syncFavicons?: boolean
  faviconStatus?: string
}
export function getSyncState(): SyncState | null {
  const raw = localStorage.getItem(STATE_KEY)
  if (!raw) return null
  const state = JSON.parse(raw) as SyncState
  if (!state.accountId || !state.deviceId || typeof state.auto !== 'boolean' || !state.scope) throw new Error('Invalid cloud sync state')
  return state
}
export function saveSyncState(state: SyncState | null): void {
  if (state) localStorage.setItem(STATE_KEY, JSON.stringify(state))
  else localStorage.removeItem(STATE_KEY)
  window.dispatchEvent(new CustomEvent('cloud-sync-state'))
}
export async function withConfigLock<T>(operation: () => Promise<T>): Promise<T> {
  if (!navigator.locks) throw new Error('This browser does not support safe multi-tab synchronization')
  return navigator.locks.request('neko-cloud-sync-v1', { mode: 'exclusive' }, operation)
}
async function authorized(interactive: boolean, webClientId: string): Promise<GoogleDrive> {
  const token = await driveToken(interactive, webClientId)
  if (!token) throw new Error('Google authorization required. Check your OAuth client configuration.')
  return new GoogleDrive(async () => token)
}
export async function connectDrive(webClientId: string): Promise<SyncState> {
  return withConfigLock(async () => {
    const old = getSyncState()
    const drive = await authorized(true, webClientId)
    const account = await drive.account()
    if (old && old.accountId !== account.permissionId) { forgetDriveToken(); throw new Error(old.migrationPending?'Different Google account. Reauthorize the original account; restored binding and baseline are retained.':'Different Google account. Disconnect before switching.') }
    const folders = await drive.findFolders()
    if (folders.length > 1) throw new Error('Multiple Neko-Tab folders; resolve duplicates in Drive before continuing.')
    if (old?.folderId && folders[0]?.id !== old.folderId) throw new Error('Previously connected folder is missing or inaccessible.')
    const state: SyncState = old ? { ...old, webClientId, lastResult: old.migrationPending ? old.lastResult : old.lastResult?.authorizationRequired ? undefined : old.lastResult } : {
      accountId: account.permissionId, accountLabel: account.emailAddress || account.displayName || account.permissionId,
      folderId: folders[0]?.id ?? null, deviceId: crypto.randomUUID(), webClientId,
      scope: { ...DEFAULT_SCOPE }, auto: true, baseline: null, lastSynced: null
    }
    saveSyncState(state)
    return state
  })
}
export async function configureSync(scope: SyncScope, auto: boolean): Promise<void> {
  return withConfigLock(async () => {
    const state = getSyncState()
    if (!state) throw new Error('Connect Google Drive first')
    if(state.scope.appearance && !scope.appearance)throw new Error('Extended appearance synchronization cannot be disabled after activation; older history may require the new schema.')
    saveSyncState({ ...state, scope, auto })
  })
}
export async function configureAssetDedup(enabled:boolean):Promise<void> {
  return withConfigLock(async()=>{
    const state=getSyncState()
    if(!state)throw new Error('Connect Google Drive first')
    saveSyncState({...state,dedupAssets:enabled})
  })
}
export async function configureFaviconSync(enabled: boolean): Promise<void> {
  return withConfigLock(async () => {
    const state=getSyncState()
    if (!state) throw new Error('Connect Google Drive first')
    saveSyncState({...state,syncFavicons:enabled,faviconStatus:undefined})
  })
}
export async function disconnectDrive(): Promise<void> {
  return withConfigLock(async () => { forgetDriveToken(); saveSyncState(null) })
}
interface Confirmation {
  fingerprint: string
  mode?: FirstSyncMode
  choices?: Record<string, ConflictChoice>
}
type Prompt = Exclude<SyncPlan, { kind: 'ready' }>
export type SyncOutcome = { kind: 'complete'; state: SyncState; report: { remoteVersions: number; downloaded: number; localWrites: number; uploaded: boolean; revisionId: string; folderId: string } } | { kind: 'prompt'; plan: Prompt; fingerprint: string }

export async function syncNow(confirmation?: Confirmation, automatic = false): Promise<SyncOutcome> {
  return withConfigLock(async () => {
    try {
    let state = getSyncState()
    if (!state) throw new Error('Connect Google Drive first')
    if(state.migrationPending)throw new Error('Verify the restored Drive binding before synchronizing')
    if (automatic && (state.restorePending || state.lastResult?.status === 'waiting')) throw new Error('Automatic sync paused pending user review')
    const drive = await authorized(false, state.webClientId)
    if ((await drive.account()).permissionId !== state.accountId) throw new Error('Google account changed; reconnect explicitly')
    const folders = await drive.findFolders()
    if (folders.length > 1) throw new Error('Multiple Neko-Tab folders; synchronization paused')
    if (state.folderId && folders[0]?.id !== state.folderId) throw new Error('Cloud folder disappeared; synchronization paused')
    if (!state.folderId) {
      if (state.baseline) throw new Error('Cloud folder disappeared')
      const folder = folders[0] ?? await drive.createFolder()
      state = { ...state, folderId: folder.id }
      saveSyncState(state)
    }
    const folderId = state.folderId
    if (!folderId) throw new Error('Missing Drive folder')
    const files = await drive.listRevisions(folderId)
    const { revisions, downloaded } = await readCloudHistory(drive, state.accountId, folderId, files)
    const local = readSnapshot(localStorage, state.scope)
    // Bind approval to the entire observed snapshot, not only the names of conflicting fields.
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify({
      account: state.accountId, folderId, scope: state.scope, local, baseline:state.baseline, restorePending:!!state.restorePending,
      remote: files.map(f => f.id).sort(), revisions: revisions.map(r => JSON.stringify(r)).sort()
    })))
    const fingerprint = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,'0')).join('')
    if (confirmation && confirmation.fingerprint !== fingerprint) throw new Error('Local or cloud data changed; review the new comparison before continuing')
    const plan = planSync({ revisions, baseline: state.baseline, local, scope: state.scope, afterRestore: state.restorePending, mode: confirmation?.mode, choices: confirmation?.choices })
    if (plan.kind !== 'ready') {
      saveSyncState({ ...state, lastResult: { status:'waiting', message:'Review synchronization before applying configuration.', at:new Date().toISOString() } })
      return { kind: 'prompt', plan, fingerprint }
    }
    const patch = buildStoragePatch(plan.data, localStorage, state.scope)
    const changes = [...patch].filter(([key, value]) => localStorage.getItem(key) !== value)
    const before = Object.fromEntries(changes.map(([key]) => [key, localStorage.getItem(key)]))
    // Only local writes require a local recovery snapshot. Never upload it.
    if (changes.length) await saveRecovery('before-cloud-sync')
    if (!equal(local, readSnapshot(localStorage, state.scope))) throw new Error('Local configuration changed; retry')
    let revisionId = plan.existingRevisionId
    if (plan.publish) {
      const revision = makeRevision(plan.data, plan.parents, state.deviceId)
      const wire = await encodeCloudRevision(revision,!!state.dedupAssets,(value,hash)=>drive.ensureBackgroundAsset(folderId,value,hash))
      await drive.writeRevision(folderId, revision.revisionId, wire)
      revisionId = revision.revisionId
    }
    if (!revisionId) throw new Error('No committed revision')
    if (!equal(local, readSnapshot(localStorage, state.scope)) ||
        changes.some(([key]) => localStorage.getItem(key) !== before[key])) throw new Error('Local configuration changed; cloud history retained, retry')
    // No await between final local check and write. Roll back on quota/write errors.
    try {
      for (const [key, value] of changes) localStorage.setItem(key, value)
      const report = { remoteVersions: files.length, downloaded, localWrites: changes.length, uploaded: plan.publish, revisionId, folderId }
      const message = 'Cloud versions read: ' + report.remoteVersions + ' (' + downloaded + ' downloaded). Local storage groups updated: ' + report.localWrites + '. ' + (report.uploaded ? 'New cloud revision uploaded.' : 'No cloud upload needed.')
      const next: SyncState = { ...state, restorePending:false, baseline: { revisionId, scope: state.scope, local: readSnapshot(localStorage, state.scope) }, lastSynced: new Date().toISOString(), lastResult:{status:'success',message,at:new Date().toISOString()} }
      saveSyncState(next)
      for (const [key] of changes) window.dispatchEvent(new CustomEvent('neko-storage-sync', { detail: key }))
      if (plan.publish) {
        try { await drive.writeCurrentIndex(folderId, revisionId) }
        catch { /* The optional index is not authoritative; revision history remains intact. */ }
      }
      // Icons are auxiliary resources, not configuration. Failure cannot roll back
      // or advance the configuration baseline and never changes revision history.
      if (next.syncFavicons !== false) {
        try {
          await syncFaviconAssets(drive,next.accountId,folderId,plan.data)
          next.faviconStatus = 'Website icons synchronized (available cached icons only).'
        } catch {
          next.faviconStatus = 'Website icon sync incomplete; configuration synchronized. Retry next sync.'
        }
        try { saveSyncState(next) } catch { /* optional status only */ }
      }
      return { kind: 'complete', state: next, report }
    } catch (error) {
      for (const [key] of changes) {
        if (before[key] === null) localStorage.removeItem(key)
        else localStorage.setItem(key, before[key]!)
      }
      throw error
    }
    } catch (error) {
      const latest = getSyncState()
      const message = error instanceof Error ? error.message : String(error)
      const authorizationRequired = /OAuth:|HTTP 401|authorization required|account changed/i.test(message) && !/network|could not load/i.test(message)
      if (latest && !(automatic && (latest.restorePending || latest.lastResult?.status === 'waiting'))) saveSyncState({ ...latest, lastResult: { status:'error', message, authorizationRequired, at:new Date().toISOString() } })
      throw error
    }
  })
}
export async function exportRecovery(): Promise<void> {
  const result = await chrome.storage.local.get(RECOVERY_KEY)
  if (!result[RECOVERY_KEY]) throw new Error('No local recovery snapshot')
  const url = URL.createObjectURL(new Blob([JSON.stringify(result[RECOVERY_KEY], null, 2)], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'neko-tab-local-recovery.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Read-only history listing. Never create, move or delete a cloud file here. */
export async function listCloudVersions() {
  return withConfigLock(async()=>{
    const state=getSyncState()
    if(!state?.folderId)throw new Error('Connect and synchronize Google Drive first')
    const drive=await authorized(false,state.webClientId)
    if((await drive.account()).permissionId!==state.accountId)throw new Error('Google account changed; reconnect explicitly')
    const folders=await drive.findFolders()
    if(folders.length!==1 || folders[0].id!==state.folderId)throw new Error('Cloud folder is missing or ambiguous')
    const files=await drive.listRevisions(state.folderId)
    const {revisions}=await readCloudHistory(drive,state.accountId,state.folderId,files)
    const heads=new Set(new RevisionGraph(revisions).heads())
    return revisions.map(revision=>({revision,isHead:heads.has(revision.revisionId)})).sort((a,b)=>b.revision.updatedAt.localeCompare(a.revision.updatedAt))
  })
}

/** Restored binding validation is read-only on Drive. No sync/asset upload, folder creation,
 * baseline reset or revision deletion is permitted here. Keep the pause on every failure. */
export async function verifyMigratedBinding():Promise<boolean>{
  return withConfigLock(async()=>{
    const state=getSyncState()
    if(!state?.migrationPending)return !state?.restorePending
    const local=readSnapshot(localStorage,state.scope)
    try{
      const drive=await authorized(false,state.webClientId)
      if((await drive.account()).permissionId!==state.accountId)throw new Error('Google account changed; reconnect explicitly')
      const folders=await drive.findFolders()
      if(folders.length>1||(state.folderId&&folders[0]?.id!==state.folderId)||(!state.folderId&&folders.length))throw new Error('Restored Drive folder is missing, changed or ambiguous')
      let resume=false
      if(state.folderId){
        const files=await drive.listRevisions(state.folderId)
        const {revisions}=await readCloudHistory(drive,state.accountId,state.folderId,files)
        const graph=new RevisionGraph(revisions)
        if(state.baseline)graph.get(state.baseline.revisionId)
        const plan=planSync({revisions,baseline:state.baseline,local,scope:state.scope})
        // Resume without publishing only for an unchanged snapshot and a verified current baseline.
        // Stale backups or independently edited cloud versions require explicit reconciliation.
        if(state.baseline&&!state.migrationReviewRequired&&equal(local,state.baseline.local)&&
          equal(state.scope as unknown as JsonObject,state.baseline.scope as unknown as JsonObject)&&
          plan.kind==='ready'&&!plan.publish&&plan.existingRevisionId===state.baseline.revisionId){
          const patch=buildStoragePatch(plan.data,localStorage,state.scope)
          const projected=readSnapshot({getItem:key=>patch.get(key)??localStorage.getItem(key)},state.scope)
          resume=equal(projected,local)
        }
      }
      if(!equal(local,readSnapshot(localStorage,state.scope)))throw new Error('Local data changed; verify again')
      saveSyncState({...state,migrationPending:false,migrationReviewRequired:undefined,migrationSourceRedirect:undefined,restorePending:!resume,
        lastResult:{status:resume?'success':'waiting',message:resume?'Restored binding verified. Original synchronization settings retained.':'Restored binding verified. Review local and cloud differences before syncing.',at:new Date().toISOString()}})
      return resume
    }catch(error){
      let message=error instanceof Error?error.message:'Unable to verify restored binding'
      if(state.webClientId&&state.migrationSourceRedirect&&state.migrationSourceRedirect!==redirectURL()&&/OAuth:/.test(message))
        message+=' The extension redirect changed; register the current redirect URI on the existing OAuth client before reauthorizing.'
      saveSyncState({...state,migrationPending:true,restorePending:true,lastResult:{status:'waiting',message:'Restored binding verification failed: '+message,authorizationRequired:/OAuth:|HTTP 401|authorization required|account changed/i.test(message),at:new Date().toISOString()}})
      return false
    }
  })
}
