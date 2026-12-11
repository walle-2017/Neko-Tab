import { backupPatch, captureBackup, differences, parseBackup, ALL_BACKUP_SCOPE } from '../sync/backupFormat.ts'
import type { BackupRecord, BackupSource } from '../sync/backupFormat.ts'
import { downloadBackup, saveRecovery } from '../sync/recoveryStore.ts'
import { getSyncState, saveSyncState, withConfigLock } from '../sync/session.ts'
import { readSnapshot } from '../sync/snapshot.ts'
import { equal } from '../sync/merge.ts'
import type { JsonObject } from '../sync/merge.ts'

export async function exportSettings(): Promise<void> {
  await withConfigLock(async()=>downloadBackup(captureBackup(localStorage,'manual')))
}
export function readBackupFile(text: string) { return parseBackup(JSON.parse(text)) }
export function previewBackup(record: BackupRecord) {
  const current = readSnapshot(localStorage,ALL_BACKUP_SCOPE)
  // Missing groups in older or partial backups must not erase unrelated local data.
  const patch = backupPatch(record,localStorage)
  const target = readSnapshot({getItem:key=>patch.get(key) ?? localStorage.getItem(key)},ALL_BACKUP_SCOPE)
  return {current,changes:differences(current,target)}
}
/** Import only after explicit preview confirmation. Never import sync identity or credentials. */
export async function restoreBackup(record: BackupRecord, expected: JsonObject, source: BackupSource = 'before-import'): Promise<void> {
  return withConfigLock(async()=>{
    const current = readSnapshot(localStorage,ALL_BACKUP_SCOPE)
    if (!equal(current,expected)) throw new Error('Local configuration changed. Review the backup again.')
    const patch = [...backupPatch(record,localStorage)].filter(([key,value])=>localStorage.getItem(key)!==value)
    if (!patch.length) return
    const before = new Map(patch.map(([key])=>[key,localStorage.getItem(key)]))
    const state = getSyncState()
    await saveRecovery(source)
    if (!equal(current,readSnapshot(localStorage,ALL_BACKUP_SCOPE)) || [...before].some(([k,v])=>localStorage.getItem(k)!==v))
      throw new Error('Local configuration changed while saving recovery; review again.')
    // Persist pause before any data writes, so page reloads and automatic sync cannot publish old data.
    if (state) saveSyncState({...state,restorePending:true,lastResult:{status:'waiting',message:'Local configuration restored. Review synchronization before resuming.',at:new Date().toISOString()}})
    try {
      for (const [key,value] of patch) localStorage.setItem(key,value)
    } catch (error) {
      try {
        for (const [key,value] of before) {
          if (value===null) localStorage.removeItem(key)
          else localStorage.setItem(key,value)
        }
        if (state) saveSyncState(state)
      } catch { throw new Error('Recovery rollback failed. Sync remains paused; restore the saved snapshot.') }
      throw error
    }
    // Reload immediately; mounted hook state must not overwrite the imported values.
    window.location.reload()
  })
}
