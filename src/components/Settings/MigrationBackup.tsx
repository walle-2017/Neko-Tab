import {useState} from 'react'
import {Download,Upload,LockKeyhole} from 'lucide-react'
import {exportMigration,readMigrationFile,previewMigration,restoreMigration} from '../../utils/migration'
import type {MigrationOptions} from '../../utils/migration'
import type {MigrationMode,MigrationRecord} from '../../sync/migrationFormat'
const optionsList:[keyof MigrationOptions,string][]=[['icons','Cached Quick Link icons'],['ai','AI providers and API keys'],['google','Google integration settings'],['binding','Drive binding and sync baseline'],['history','Local recovery history']]
export function MigrationBackup({disabled}:{disabled:boolean}){
  const [opts,setOpts]=useState<MigrationOptions>({icons:true,ai:true,google:true,binding:true,history:true})
  const [password,setPassword]=useState('')
  const [repeat,setRepeat]=useState('')
  const [importPassword,setImportPassword]=useState('')
  const [busy,setBusy]=useState(false)
  const [status,setStatus]=useState('')
  const [failed,setFailed]=useState(false)
  const [pending,setPending]=useState<{record:MigrationRecord;preview:ReturnType<typeof previewMigration>}|null>(null)
  const [mode,setMode]=useState<MigrationMode>('reinstall')
  const blocked=disabled||busy||!!pending
  const run=async(op:()=>Promise<void>)=>{setBusy(true);setFailed(false);setStatus('');try{await op()}catch(e){setFailed(true);setStatus(e instanceof Error?e.message:'Migration failed')}finally{setBusy(false)}}
  return <div className="saas-card">
    <label className="saas-label"><LockKeyhole size={16}/> Full Migration Backup</label>
    <p>For reinstalling or moving to a new device. The file is encrypted with your password. Never uploaded by Cloud Sync. OAuth tokens are not exported.</p>
    {optionsList.map(([key,label])=><label key={key} style={{display:'block'}}><input type="checkbox" checked={opts[key]} disabled={blocked} onChange={e=>setOpts(old=>({...old,[key]:e.target.checked}))}/> {label}</label>)}
    <p className="saas-hint">Application settings are always included. Use a strong unique passphrase (at least 12 characters). There is no password recovery.</p>
    <input className="saas-input" type="password" autoComplete="new-password" placeholder="Backup password" value={password} disabled={blocked} onChange={e=>setPassword(e.target.value)}/>
    <input className="saas-input" type="password" autoComplete="new-password" placeholder="Confirm password" value={repeat} disabled={blocked} onChange={e=>setRepeat(e.target.value)}/>
    <button className="saas-btn-primary" disabled={blocked||password.length<12||password!==repeat} onClick={()=>void run(async()=>{try{await exportMigration(password,opts);setStatus('Encrypted migration backup exported. Keep the file and password safe.')}finally{setPassword('');setRepeat('')}})}><Download size={16}/> Export encrypted migration backup</button>
    <div style={{marginTop:16}}>
      <label className="saas-label">Import encrypted migration backup</label>
      <input className="saas-input" type="password" autoComplete="off" placeholder="Migration password" value={importPassword} disabled={blocked} onChange={e=>setImportPassword(e.target.value)}/>
      <label className="saas-upload-area"><Upload size={20}/><span>Select encrypted file</span>
        <input className="saas-hidden-file" type="file" accept=".json,application/json" disabled={blocked||importPassword.length<12} onChange={e=>{
          const file=e.target.files?.[0];e.target.value='';if(!file)return
          void run(async()=>{try{if(file.size>65*1024*1024)throw new Error('Migration file exceeds 65 MB');const record=await readMigrationFile(await file.text(),importPassword);setPending({record,preview:previewMigration(record)})}finally{setImportPassword('')}})
        }}/>
      </label>
    </div>
    {pending&&<div className="cloud-recovery-diff" style={{marginTop:12}}>
      <strong>Review migration restore</strong>
      <p>Local configuration will be restored. Existing icon cache entries are kept. Selected AI credentials will replace the local provider list; keys are never displayed here.</p>
      <p>AI providers: {pending.record.ai?.providers.map(p=>p.name+(p.baseUrl?' ('+p.baseUrl+')':'')).join(', ')||'None included'}</p>
      <p>Icons: {pending.record.backup.favicons?.length??0}; recovery snapshots: {pending.record.history?.length??0}</p>
      <p>Drive binding: {pending.record.binding?.accountLabel||'Not included'}</p>
      {pending.record.binding&&<p>Folder: {pending.record.binding.folderId||'Not yet created'} · Baseline: {pending.record.binding.baseline?.revisionId||'None'}</p>}
      {pending.preview.redirectChanged&&<p role="alert">OAuth redirect URL changed. Update the registered redirect URI if Google rejects authorization.</p>}
      {pending.record.binding&&pending.preview.bindingRaw!==null&&<p role="alert">A Drive binding already exists. Import this backup on a fresh installation; its existing baseline will not be replaced.</p>}
      <fieldset disabled={busy}><legend>Restore mode</legend>
        <label><input type="radio" checked={mode==='reinstall'} onChange={()=>setMode('reinstall')}/> Same device reinstall (keep device ID)</label>
        <label><input type="radio" checked={mode==='new-device'} onChange={()=>setMode('new-device')}/> New device (generate a new ID)</label>
      </fieldset>
      <p>Drive verification is read-only. Authorization or changed cloud history may require review before resuming sync.</p>
      <button className="saas-btn-secondary" disabled={busy} onClick={()=>setPending(null)}>Cancel</button>
      <button className="saas-btn-primary" disabled={disabled||busy||!!pending.record.binding&&pending.preview.bindingRaw!==null} onClick={()=>void run(async()=>{await restoreMigration(pending.record,pending.preview,mode);setPending(null)})}>{busy?'Restoring…':'Confirm migration restore'}</button>
    </div>}
    {status&&<p role={failed?'alert':'status'}>{status}</p>}
  </div>
}
