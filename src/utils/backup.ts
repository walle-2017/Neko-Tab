import { backupPatch, captureBackup, differences, parseBackup, ALL_BACKUP_SCOPE, parseBackupIcons } from '../sync/backupFormat.ts'
import type { BackupRecord, BackupSource } from '../sync/backupFormat.ts'
import { downloadBackup, saveRecovery } from '../sync/recoveryStore.ts'
import { getSyncState, saveSyncState, withConfigLock } from '../sync/session.ts'
import { readSnapshot } from '../sync/snapshot.ts'
import { equal } from '../sync/merge.ts'
import type { JsonObject } from '../sync/merge.ts'
import { quickLinkOrigins, validateRasterIcon } from '../sync/faviconAsset.ts'
import { readIcon, insertMissingIcons } from './faviconCache.ts'
import type { FaviconEntry } from './faviconCache.ts'

export async function exportSettings(includeIcons = false): Promise<number> {
  return withConfigLock(async()=>{
    const record = captureBackup(localStorage,'manual')
    if (includeIcons) {
      const icons: FaviconEntry[] = []
      for (const origin of quickLinkOrigins(record.data)) {
        const entry = await readIcon(origin)
        if (entry) {
          try { await validateRasterIcon(entry); icons.push(entry) } catch { /* omit damaged caches */ }
        }
      }
      record.favicons = parseBackupIcons(icons,record.data)
    }
    downloadBackup(record)
    return record.favicons?.length || 0
  })
}
export async function readBackupFile(text: string) {
  const parsed = parseBackup(JSON.parse(text))
  for (const entry of parsed.backup.favicons || []) await validateRasterIcon(entry)
  return parsed
}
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
    const icons = parseBackupIcons(record.favicons || [],record.data)
    for (const entry of icons) await validateRasterIcon(entry)
    if (!equal(current,readSnapshot(localStorage,ALL_BACKUP_SCOPE))) throw new Error('Local configuration changed. Review the backup again.')
    if (!patch.length) { await insertMissingIcons(icons); return }
    const before = new Map(patch.map(([key])=>[key,localStorage.getItem(key)]))
    const state = getSyncState()
    await saveRecovery(source)
    if (!equal(current,readSnapshot(localStorage,ALL_BACKUP_SCOPE)) || [...before].some(([k,v])=>localStorage.getItem(k)!==v))
      throw new Error('Local configuration changed while saving recovery; review again.')
    // Icons are auxiliary, additive and never replace existing cache. Commit their
    // single transaction before configuration changes; a cache failure cannot
    // leave partially restored configuration or alter the cloud sync baseline.
    await insertMissingIcons(icons)
    if (!equal(current,readSnapshot(localStorage,ALL_BACKUP_SCOPE)) || [...before].some(([k,v])=>localStorage.getItem(k)!==v))
      throw new Error('Local configuration changed while restoring icons; review again. Added cache entries are retained.')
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
