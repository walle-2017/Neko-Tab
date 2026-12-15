import { useEffect, useRef, useState } from 'react'
import { MigrationBackup } from './MigrationBackup'
import { Download, Upload, RotateCcw, History } from 'lucide-react'
import { exportSettings, readBackupFile, previewBackup, restoreBackup } from '../../utils/backup'
import { downloadBackup, listRecovery } from '../../sync/recoveryStore'
import { listCloudVersions } from '../../sync/session'
import { makeBackup } from '../../sync/backupFormat'
import type { BackupRecord } from '../../sync/backupFormat'

const label = (source: BackupRecord['source']) => ({
  manual:'Manual backup', 'before-cloud-sync':'Before cloud sync', 'before-import':'Before import',
  'before-restore':'Before restore', legacy:'Legacy recovery'
})[source]
export function BackupRestore({unsaved}:{unsaved:boolean}) {
  const [history,setHistory] = useState<BackupRecord[]>([])
  const [cloud,setCloud] = useState<Awaited<ReturnType<typeof listCloudVersions>>|null>(null)
  const [includeIcons,setIncludeIcons] = useState(false)
  const [busy,setBusy] = useState(false)
  const [message,setMessage] = useState('')
  const [error,setError] = useState(false)
  const [pending,setPending] = useState<{record:BackupRecord; preview:ReturnType<typeof previewBackup>; ignored:string[]; recovery:boolean}|null>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const hasPending = !!pending
  useEffect(()=>{
    let alive = true
    listRecovery().then(items=>{if(alive)setHistory(items)}).catch(e=>{if(alive){setError(true);setMessage(String(e))}})
    return ()=>{alive=false}
  },[])
  useEffect(()=>{
    const d=dialog.current
    if(!hasPending||!d)return
    if(!d.open)d.showModal()
    return ()=>{if(d.open)d.close()}
  },[hasPending])
  const run = async (op:()=>Promise<void>) => {
    setBusy(true);setError(false);setMessage('')
    try{await op()}catch(e){setError(true);setMessage(e instanceof Error?e.message:String(e));setPending(null)}finally{setBusy(false)}
  }
  const review = (record:BackupRecord,ignored:string[]=[],recovery=false) => {
    setPending({record,preview:previewBackup(record),ignored,recovery})
  }
  return <div className="saas-section">
    <div className="saas-card">
      <label className="saas-label">Manual Backup</label>
      <p>Export supported configuration, Quick Links, startup sites, RSS, focus settings, background, notes, checklist and journal. Credentials, account caches and sync identity are excluded.</p>
      <label><input type="checkbox" checked={includeIcons} disabled={busy||hasPending} onChange={e=>setIncludeIcons(e.target.checked)}/> Include cached website icons</label>
      <p className="saas-hint">Only available Quick Link icons are included. Existing local icons are kept on import; no website requests are needed.</p>
      <button className="saas-btn-primary" disabled={busy||unsaved||hasPending} onClick={()=>void run(async()=>{const count=await exportSettings(includeIcons);setMessage('Backup exported. '+(includeIcons ? count+' cached website icons included. ' : '')+'Cloud configuration unchanged.')})}><Download size={16}/> Export configuration</button>
      <label className="saas-upload-area">
        <Upload size={22}/><span>Import configuration</span>
        <input className="saas-hidden-file" type="file" accept=".json,application/json" disabled={busy||unsaved||hasPending} onChange={e=>{
          const file=e.target.files?.[0];e.target.value='';if(!file)return
          void run(async()=>{if(file.size>32*1024*1024)throw new Error('Backup exceeds 32 MB');const parsed=await readBackupFile(await file.text());review(parsed.backup,parsed.ignoredKeys)})
        }}/>
      </label>
      <p className="saas-hint">Existing and version 2 backup files are accepted. Only supported groups present in the file are restored. Cloud synchronization pauses until explicitly reconciled.</p>
      {unsaved && <p>Save or discard other settings changes before importing or exporting.</p>}
    </div>
    <MigrationBackup disabled={unsaved||busy||hasPending}/>
    <div className="saas-card">
      <label className="saas-label"><History size={16}/> Local Recovery</label>
      <p>Up to 10 distinct recovery snapshots saved before local configuration changes. Never uploaded to Drive.</p>
      {!history.length && <p className="saas-hint">No recovery snapshots yet.</p>}
      {history.map(record=><div key={record.id} className="cloud-recovery-row">
        <div><strong>{label(record.source)}</strong><div>{new Date(record.createdAt).toLocaleString()}</div></div>
        <button className="saas-btn-secondary" disabled={busy||hasPending} onClick={()=>void run(async()=>downloadBackup(record))}><Download size={14}/> Export</button>
        <button className="saas-btn-secondary" disabled={busy||unsaved||hasPending} onClick={()=>void run(async()=>review(record,[],true))}><RotateCcw size={14}/> Restore</button>
      </div>)}
    </div>
    <div className="saas-card">
      <label className="saas-label"><History size={16}/> Cloud Version History</label>
      <p>Read existing Drive revisions. Restoring a historical version affects this device first and pauses sync. No cloud history is deleted.</p>
      <button className="saas-btn-secondary" disabled={busy||hasPending} onClick={()=>void run(async()=>setCloud(await listCloudVersions()))}>Browse cloud versions</button>
      {cloud && <p>{cloud.length} versions. All existing versions are retained; automatic cloud cleanup is disabled. With no confirmed baseline from every offline device, no revision is considered safe to delete.</p>}
      {cloud?.map(({revision,isHead})=><div key={revision.revisionId} className="cloud-recovery-row">
        <div><strong>{isHead?'Current head':'Historical version'}</strong><div>{new Date(revision.updatedAt).toLocaleString()}</div><div>{revision.revisionId.slice(0,12)}</div></div>
        <button className="saas-btn-secondary" disabled={busy||hasPending} onClick={()=>void run(async()=>downloadBackup(makeBackup(revision.data,'manual','partial')))}>Export</button>
        <button className="saas-btn-secondary" disabled={busy||unsaved||hasPending} onClick={()=>void run(async()=>review(makeBackup(revision.data,'manual','partial'),[],true))}>Restore locally</button>
      </div>)}
    </div>
    {pending&&<dialog ref={dialog} className="cloud-sync-dialog" aria-labelledby="backup-review-title" onClick={e=>e.stopPropagation()} onCancel={e=>{e.preventDefault();if(!busy)setPending(null)}}>
      <div className="cloud-sync-dialog-content">
        <h3 id="backup-review-title" className="saas-title">Review {pending.recovery?'recovery':'import'}</h3>
        <p>{pending.preview.changes.length} configuration differences. Missing groups are retained. This action restores local data only. Configuration changes pause cloud synchronization; icon-only additions do not.</p>
        {pending.record.favicons !== undefined && <p>{pending.record.favicons.length} website icons included. Only missing local icons will be added; existing icons are retained.</p>}
        {pending.ignored.length>0&&<p>Legacy unsupported or private keys skipped: {pending.ignored.join(', ')}</p>}
        <div className="cloud-recovery-diff">{pending.preview.changes.map((diff,i)=><div key={i}>{diff.kind}: {diff.path}</div>)}</div>
        <div className="cloud-sync-dialog-actions">
          <button className="saas-btn-secondary" disabled={busy} onClick={()=>setPending(null)}>Cancel</button>
          <button className="saas-btn-primary" disabled={busy||unsaved} onClick={()=>void run(async()=>{await restoreBackup(pending.record,pending.preview.current,pending.recovery?'before-restore':'before-import');setPending(null);setHistory(await listRecovery());setMessage('Restore completed. Review Cloud Sync before resuming.')})}>{busy?'Restoring…':'Confirm local restore'}</button>
        </div>
      </div>
    </dialog>}
    {message&&<p role={error?'alert':'status'} style={{color:error?'var(--status-danger,#f87171)':'var(--text-primary)'}}>{message}</p>}
  </div>
}
