import { appendHistory, captureBackup, parseBackup } from './backupFormat.ts'
import type { BackupRecord, BackupSource } from './backupFormat.ts'
export const HISTORY_KEY = 'cloud-sync-recovery-history-v2'
const LEGACY_KEY = 'cloud-sync-recovery-v1'
export async function listRecovery(): Promise<BackupRecord[]> {
  const result = await chrome.storage.local.get([HISTORY_KEY,LEGACY_KEY])
  const history = result[HISTORY_KEY]
  if (Array.isArray(history)) return history.map(item=>parseBackup(item).backup).slice(0,10)
  if (result[LEGACY_KEY]) {
    const record = parseBackup(result[LEGACY_KEY]).backup
    record.id = 'legacy-recovery'
    return [record]
  }
  return []
}
/** Called with shared configuration lock. If quota is exceeded, stop before modifying data. */
export async function saveRecovery(source: BackupSource): Promise<void> {
  const record = captureBackup(localStorage,source)
  const history = appendHistory(await listRecovery(),record)
  await chrome.storage.local.set({[HISTORY_KEY]:history})
}
export function downloadBackup(record: BackupRecord): void {
  const url = URL.createObjectURL(new Blob([JSON.stringify(record,null,2)],{type:'application/json'}))
  const link = document.createElement('a')
  link.href = url
  link.download = 'neko-tab-backup-'+record.createdAt.slice(0,10)+'-'+record.id+'.json'
  document.body.appendChild(link); link.click(); link.remove()
  setTimeout(()=>URL.revokeObjectURL(url),1000)
}
