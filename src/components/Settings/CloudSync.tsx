import { useEffect, useRef, useState } from 'react'
import { Cloud, RefreshCw, ExternalLink, ChevronDown, ChevronRight, Circle, CheckCircle2, AlertCircle, Clock, LoaderCircle } from 'lucide-react'
import { differences } from '../../sync/backupFormat'
import { OAuthRedirectHelp } from './OAuthRedirectHelp'
import { retryMissingIcons } from '../../utils/favicon'
import { configureFaviconSync, configureAssetDedup, configureSync, connectDrive, disconnectDrive, getSyncState, syncNow, verifyMigratedBinding, STATE_KEY } from '../../sync/session'
import type { SyncOutcome, SyncState } from '../../sync/session'
import type { FirstSyncMode } from '../../sync/engine'
import type { ConflictChoice } from '../../sync/merge'
import { ConflictPreview } from './ConflictPreview'

export function CloudSync({ unsaved, openBackup }: { unsaved: boolean; openBackup: () => void }) {
  const [state, setState] = useState<SyncState | null>(null)
  const [clientId, setClientId] = useState('')
  const [oauthExpanded, setOauthExpanded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState(false)
  const [syncStatus, setSyncStatus] = useState<'idle' | 'syncing' | 'waiting' | 'success' | 'error'>('idle')
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [pending, setPending] = useState<Extract<SyncOutcome, {kind:'prompt'}> | null>(null)
  const [mode, setMode] = useState<FirstSyncMode>('merge')
  const [choices, setChoices] = useState<Record<string, ConflictChoice>>({})
  const [approvedMode, setApprovedMode] = useState<FirstSyncMode | undefined>()
  const refresh = () => {
    try { const next = getSyncState(); setState(next); if (next?.lastResult?.authorizationRequired) setOauthExpanded(true) } catch (e) { setError(true); setMessage(String(e)) }
  }
  useEffect(() => {
    refresh()
    const stored = getSyncState()
    if (stored) {
      setClientId(stored.webClientId)
      setSyncStatus(stored.lastResult?.status ?? (stored.lastSynced ? 'success' : 'idle'))
      setMessage(stored.lastResult?.message ?? '')
      setError(stored.lastResult?.status === 'error')
      setOauthExpanded(!!stored.lastResult?.authorizationRequired)
    }
    const handler = (event: StorageEvent) => { if (event.key === STATE_KEY) { refresh(); const next=getSyncState(); if(next?.lastResult){setSyncStatus(next.lastResult.status);setMessage(next.lastResult.message);setError(next.lastResult.status==='error')} } }
    window.addEventListener('cloud-sync-state', refresh)
    window.addEventListener('storage', handler)
    return () => { window.removeEventListener('cloud-sync-state', refresh); window.removeEventListener('storage', handler) }
  }, [])
  const run = async (operation: () => Promise<void>, syncing = false) => {
    setBusy(true); setError(false); setMessage('')
    if (syncing) setSyncStatus('syncing')
    try { await operation(); refresh() }
    catch (e) { setError(true); setSyncStatus('error'); setMessage(e instanceof Error ? e.message : String(e)); if (/OAuth:|HTTP 401|authorization required|account changed/i.test(String(e)) && !/network|could not load/i.test(String(e))) setOauthExpanded(true); setPending(null); setChoices({}); setApprovedMode(undefined) }
    finally { setBusy(false) }
  }
  const handleOutcome = (outcome: SyncOutcome) => {
    if (outcome.kind === 'complete') {
      setSyncStatus('success'); setPending(null); setChoices({}); setApprovedMode(undefined); setMessage('Synchronization completed. Cloud versions read: ' + outcome.report.remoteVersions + ' (' + outcome.report.downloaded + ' downloaded). Local storage groups updated: ' + outcome.report.localWrites + '. ' + (outcome.report.uploaded ? 'New cloud revision uploaded.' : 'No cloud upload needed.') + ' Revision: ' + outcome.report.revisionId)
    } else {
      setPending(outcome); setSyncStatus('waiting'); setMessage('Waiting for your confirmation. No configuration has been applied yet.')
      if (outcome.plan.kind === 'first-sync') setMode(outcome.plan.recommendedMode)
    }
  }
  const begin = () => run(async () => {
    setPending(null); setChoices({}); setApprovedMode(undefined)
    handleOutcome(await syncNow())
  }, true)
  const approve = () => run(async () => {
    if (!pending) return
    const selected = pending.plan.kind === 'first-sync' ? mode : approvedMode
    setApprovedMode(selected)
    handleOutcome(await syncNow({ fingerprint: pending.fingerprint, mode: selected, choices }))
  }, true)
  const reconnect = () => run(async () => {
    await connectDrive(clientId)
    if(getSyncState()?.migrationPending)await verifyMigratedBinding()
    const next=getSyncState()
    setSyncStatus(next?.lastResult?.status ?? 'idle')
    setOauthExpanded(!!next?.migrationPending&&!!next?.lastResult?.authorizationRequired)
    setMessage(next?.lastResult?.message || 'Connected. Use Sync Now to synchronize.')
  })
  const verifyBinding = () => run(async()=>{
    await verifyMigratedBinding()
    const next=getSyncState()
    setSyncStatus(next?.lastResult?.status ?? 'idle')
    setMessage(next?.lastResult?.message||'Verification completed.')
  })
  const hasPending = !!pending
  useEffect(() => {
    const dialog = dialogRef.current
    if (!hasPending || !dialog) return
    if (!dialog.open) dialog.showModal()
    return () => { if (dialog.open) dialog.close() }
  }, [hasPending])
  const cancelConfirmation = () => {
    if (busy) return
    setPending(null); setChoices({}); setApprovedMode(undefined)
    setSyncStatus(state?.restorePending ? 'waiting' : 'idle'); setMessage(state?.restorePending ? 'Synchronization remains paused. Cloud data unchanged.' : 'Synchronization cancelled. No configuration was applied.')
  }
  const paused = !!state?.restorePending && !hasPending && syncStatus !== 'syncing'
  const visibleStatus = paused ? 'waiting' : syncStatus
  const disabled = busy || unsaved
  const conflictReady = pending?.plan.kind === 'conflict' && pending.plan.conflicts.every(c =>
    !!choices[pending.plan.kind === 'conflict' ? pending.plan.choicePrefix + JSON.stringify(c.path) : ''])
  return <div className="saas-section">
    <div className="saas-card">
      <label className="saas-label"><Cloud size={16} /> Google Drive</label>
      <p className="saas-hint">Visible Neko-Tab folder in My Drive. Configuration files are not client-side encrypted. API keys, tokens and cached account data are excluded.</p>
      <p>{state ? (state.lastResult?.authorizationRequired ? 'Authorization required: ' : 'Account linked: ') + state.accountLabel : 'Not connected'}</p>
      {state?.folderId && <p className="saas-hint" style={{overflowWrap:'anywhere'}}>Folder ID: {state.folderId}</p>}
      {state?.folderId && <a href={'https://drive.google.com/drive/folders/' + encodeURIComponent(state.folderId)} target="_blank" rel="noreferrer"><ExternalLink size={14}/> Open sync folder</a>}
      {state && <button type="button" className="cloud-sync-disclosure" aria-expanded={oauthExpanded} disabled={busy || hasPending} onClick={() => setOauthExpanded(v => !v)}>{oauthExpanded ? <ChevronDown size={16}/> : <ChevronRight size={16}/>} OAuth configuration</button>}
      {(!state || oauthExpanded) && <>
      <label className="saas-label">Web OAuth client ID (optional)</label>
      <input className="saas-input" value={clientId} disabled={busy || hasPending} onChange={e => setClientId(e.target.value.trim())} placeholder="Use configured extension OAuth by default"/>
      {!state?.migrationPending&&<OAuthRedirectHelp disabled={busy||hasPending}/>}<p className="saas-hint">Leave the Web client ID empty only if your build has a configured native OAuth client.</p>
      <button className="saas-btn-primary" disabled={busy || hasPending} onClick={() => void reconnect()}>{state ? 'Reconnect' : 'Connect Google Drive'}</button>
      </>}
      {state && <button className="saas-btn-secondary" disabled={busy || hasPending} onClick={() => void run(async () => { if (!window.confirm('Disconnect sync? Local and cloud files will be kept, but this device’s binding and synchronization baseline will be removed.')) return; await disconnectDrive(); setPending(null); setChoices({}); setApprovedMode(undefined); setMessage('Disconnected.') })}>Disconnect</button>}
    </div>
    {state && <div className="saas-card">
      <label className="saas-label">Synchronization</label>
      <label><input type="checkbox" checked={state.auto} disabled={busy || !!pending} onChange={e => void run(() => configureSync(state.scope, e.target.checked))}/> Automatic sync every 5 minutes (while an active new tab is open)</label>
      <p className="saas-hint">Theme, settings, Quick Links, aliases, RSS, startup and focus configuration are included.</p>
      <label><input type="checkbox" checked={state.scope.background} disabled={busy || !!pending} onChange={e => void run(() => configureSync({...state.scope, background:e.target.checked}, state.auto))}/> Background image</label>
      <label><input type="checkbox" checked={state.scope.scratchpad} disabled={busy || !!pending} onChange={e => void run(() => configureSync({...state.scope, scratchpad:e.target.checked}, state.auto))}/> Notes, checklist and journal</label>
      <label><input type="checkbox" checked={state.syncFavicons !== false} disabled={busy || !!pending} onChange={e=>void run(()=>configureFaviconSync(e.target.checked))}/> Website icons (Quick Links only)</label>
      <p className="saas-hint">Cached website icons are stored separately from configuration history. Missing icons are fetched without cookies; no third-party icon service is used.</p>
      {state.faviconStatus && <p className="saas-hint">{state.faviconStatus}</p>}
      <button className="cloud-sync-disclosure" type="button" onClick={retryMissingIcons} disabled={busy || hasPending}><RefreshCw size={14}/> Refresh Missing Icons</button>
      <details><summary>Advanced storage settings</summary>
        <label><input type="checkbox" checked={!!state.scope.appearance} disabled={busy || hasPending || !!state.scope.appearance} onChange={e=>{if(e.target.checked&&window.confirm('Upgrade every synchronized device to v2.3.0 or newer first. Extended appearance revisions are not readable by older versions. This activation cannot be undone without losing historical compatibility. Enable now?'))void run(()=>configureSync({...state.scope,appearance:true},state.auto))}}/> Synchronize extended appearance (all devices must support v2.3.0)</label>
        <p className="saas-hint">Off by default. Custom themes and text style remain local; legacy theme/font selections continue to sync. Once enabled, older builds cannot read newly published extended appearance revisions.</p>
        <label><input type="checkbox" checked={!!state.dedupAssets} disabled={busy || hasPending} onChange={e => { const enabled=e.target.checked; if(enabled && !window.confirm('Enable only after upgrading every connected browser to a version that supports asset references. Older versions will stop syncing newer revisions. Continue?')) return; void run(()=>configureAssetDedup(enabled)) }}/> Deduplicate background images (all devices must support the new format)</label>
        <p className="saas-hint">Existing files are unchanged. New revisions can reference a verified shared background asset. Older builds cannot read this new format even if you later disable writing it.</p>
      </details>
      <p className="saas-hint">Last successful sync: {state.lastSynced ? new Date(state.lastSynced).toLocaleString() : 'Never'}</p>
      {unsaved && <p className="saas-hint">Save or discard other settings changes before syncing.</p>}
      <div className={'cloud-sync-status cloud-sync-status--' + visibleStatus} role="status" aria-live="polite">
        {syncStatus === 'syncing' ? <LoaderCircle size={18} className="cloud-sync-spinner"/> : visibleStatus === 'waiting' ? <Clock size={18}/> : syncStatus === 'success' ? <CheckCircle2 size={18}/> : syncStatus === 'error' ? <AlertCircle size={18}/> : <Circle size={14}/>}
        <div>
          <strong>{state.migrationPending ? (state.lastResult?.authorizationRequired||error?'Google authorization required':'Restored Drive binding requires verification') : paused ? 'Paused after restore' : syncStatus === 'syncing' ? 'Synchronizing…' : syncStatus === 'waiting' ? 'Waiting for confirmation' : syncStatus === 'success' ? 'Synchronization successful' : syncStatus === 'error' ? 'Operation failed' : 'Ready to sync'}</strong>
          {state.migrationPending ? <div>Automatic sync is paused. The restored binding and baseline are retained until verification succeeds.</div> : paused ? <div>Review local and cloud differences to resume synchronization. Automatic sync is paused.</div> : syncStatus === 'waiting' && <div>{hasPending ? 'Confirm the synchronization strategy in the dialog.' : 'Review pending changes to continue.'}</div>}
          {syncStatus === 'syncing' && <div>Checking cloud data and applying confirmed changes.</div>}
        </div>
      </div>
      {state.migrationPending && <div className="oauth-recovery-panel">
        <p role={error?'alert':'status'} style={{overflowWrap:'anywhere'}}>{error&&message?message:state.lastResult?.message||'Verify the restored binding before synchronization.'}</p>
        {(state.webClientId||clientId)&&<OAuthRedirectHelp previous={state.migrationSourceRedirect} disabled={busy||hasPending}/>}
        <div className="oauth-redirect-actions">
          {(state.lastResult?.authorizationRequired||error)&&<button type="button" className="saas-btn-primary" disabled={disabled||hasPending} onClick={()=>void reconnect()}>Reauthorize Google Drive</button>}
          <button type="button" className="saas-btn-secondary" disabled={disabled||hasPending} onClick={()=>void verifyBinding()}>Verify restored Drive binding</button>
        </div>
      </div>}
      <button className="saas-btn-primary cloud-sync-action" disabled={disabled || hasPending || state.migrationPending} onClick={() => void begin()}><RefreshCw size={16}/> {state.migrationPending?'Verification required before sync':syncStatus === 'syncing' ? 'Synchronizing…' : hasPending ? 'Awaiting confirmation' : paused || syncStatus === 'waiting' ? 'Review and sync' : 'Sync Now'}</button>
      <button type="button" className="cloud-sync-disclosure" disabled={busy || hasPending} onClick={openBackup}>Open Backup &amp; Restore <ChevronRight size={14}/></button>
    </div>}
    {pending && <dialog ref={dialogRef} className="cloud-sync-dialog" aria-labelledby="cloud-sync-dialog-title" onClick={e => e.stopPropagation()} onCancel={e => { e.preventDefault(); cancelConfirmation() }}>
      <div className="cloud-sync-dialog-content">
      <h3 className="saas-title" id="cloud-sync-dialog-title">{pending.plan.kind === 'first-sync' ? (pending.plan.afterRestore ? 'Review restored configuration' : 'First synchronization') : 'Resolve synchronization conflicts'}</h3>
      {pending.plan.kind === 'first-sync' ? <>
        <p>{pending.plan.afterRestore ? 'Your local configuration was restored. Choose how to reconcile it with the cloud. Cancel keeps synchronization paused.' : pending.plan.recommendedMode === 'remote' ? 'Your selected local configuration matches the application defaults. Restoring the cloud configuration is recommended.' : 'Both devices have configuration. Smart merge is recommended to retain independent changes.'}</p>
        <fieldset className="cloud-sync-options" disabled={busy}>
          <legend className="saas-label">Choose a synchronization strategy</legend>
          {([
            ['remote', 'Use cloud configuration', 'Restore existing cloud data to this device.'],
            ['merge', 'Smart merge', 'Keep independent changes and ask about conflicts.'],
            ['local', 'Use local configuration', 'Upload this device’s selected configuration to the cloud.']
          ] as const).map(([value, title, description]) => <label className={'cloud-sync-option' + (mode === value ? ' selected' : '')} key={value}>
            <input type="radio" name="cloud-sync-mode" value={value} checked={mode === value} onChange={() => setMode(value)}/>
            <span><strong>{title}{pending.plan.kind === 'first-sync' && !pending.plan.afterRestore && pending.plan.recommendedMode === value ? ' (recommended)' : ''}</strong><small>{description}</small></span>
          </label>)}
        </fieldset>
        {pending.plan.afterRestore && <div className="cloud-recovery-diff">
          <strong>Local changes relative to cloud (review before publishing)</strong>
          {differences(pending.plan.remote,pending.plan.local).map((d,i)=><div key={i}>{d.kind}: {d.path}</div>)}
          <p>Missing groups are retained where supported. Selecting local or merge may propagate deletions to other devices.</p>
        </div>}
        <p className="cloud-sync-note">Only enabled synchronization groups are affected. A local recovery snapshot is saved before changes are applied.</p>
      </> : <>
        <label className="saas-label">Resolve {pending.plan.stage} conflicts</label>
        {pending.plan.conflicts.map(conflict => {
          if(pending.plan.kind !== 'conflict')return null
          const key = pending.plan.choicePrefix + JSON.stringify(conflict.path)
          const cloud=pending.plan.stage==='cloud'
          return <div key={key} style={{ marginBottom: 12 }}>
            <ConflictPreview conflict={conflict} context={pending.plan.context} cloud={cloud}/>
            <select className="saas-input" disabled={busy} value={choices[key] || ''} onChange={e => setChoices(old => ({ ...old, [key]: e.target.value as ConflictChoice }))}>
              <option value="">Choose a version</option><option value="local">{cloud?'Keep Cloud A':'Keep local version'}</option><option value="remote">{cloud?'Keep Cloud B':'Keep cloud version'}</option>
            </select>
          </div>
        })}
      </>}
      <div className="cloud-sync-dialog-actions">
        <button className="saas-btn-secondary" disabled={busy} onClick={cancelConfirmation}>Cancel</button>
        <button className="saas-btn-primary" disabled={disabled || (pending.plan.kind === 'conflict' && !conflictReady)} onClick={() => void approve()}>{busy ? <><LoaderCircle size={16} className="cloud-sync-spinner"/> Synchronizing…</> : 'Confirm and sync'}</button>
      </div>
      </div>
    </dialog>}
    {message && !state?.migrationPending && <p role={error ? 'alert' : 'status'} style={{ color: error ? 'var(--status-danger)' : 'var(--text-primary)', overflowWrap: 'anywhere' }}>{message}</p>}
  </div>
}
