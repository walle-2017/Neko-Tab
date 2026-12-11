import { useEffect, useState } from 'react'
import { Cloud, RefreshCw, Download, ExternalLink } from 'lucide-react'
import { redirectURL } from '../../sync/auth'
import { configureSync, connectDrive, disconnectDrive, exportRecovery, getSyncState, syncNow, STATE_KEY } from '../../sync/session'
import type { SyncOutcome, SyncState } from '../../sync/session'
import type { FirstSyncMode } from '../../sync/engine'
import type { ConflictChoice, Value } from '../../sync/merge'

const preview = (value: Value) => value === undefined ? '(deleted)' : JSON.stringify(value).slice(0, 600)

export function CloudSync({ unsaved }: { unsaved: boolean }) {
  const [state, setState] = useState<SyncState | null>(null)
  const [clientId, setClientId] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState(false)
  const [pending, setPending] = useState<Extract<SyncOutcome, {kind:'prompt'}> | null>(null)
  const [mode, setMode] = useState<FirstSyncMode>('merge')
  const [choices, setChoices] = useState<Record<string, ConflictChoice>>({})
  const [approvedMode, setApprovedMode] = useState<FirstSyncMode | undefined>()
  const refresh = () => {
    try { setState(getSyncState()) } catch (e) { setError(true); setMessage(String(e)) }
  }
  useEffect(() => {
    refresh()
    const stored = getSyncState()
    if (stored) setClientId(stored.webClientId)
    const handler = (event: StorageEvent) => { if (event.key === STATE_KEY) refresh() }
    window.addEventListener('cloud-sync-state', refresh)
    window.addEventListener('storage', handler)
    return () => { window.removeEventListener('cloud-sync-state', refresh); window.removeEventListener('storage', handler) }
  }, [])
  const run = async (operation: () => Promise<void>) => {
    setBusy(true); setError(false); setMessage('')
    try { await operation(); refresh() }
    catch (e) { setError(true); setMessage(e instanceof Error ? e.message : String(e)); setPending(null); setChoices({}); setApprovedMode(undefined) }
    finally { setBusy(false) }
  }
  const handleOutcome = (outcome: SyncOutcome) => {
    if (outcome.kind === 'complete') {
      setPending(null); setChoices({}); setApprovedMode(undefined); setMessage('Synchronization completed. Cloud versions read: ' + outcome.report.remoteVersions + '. Local storage groups updated: ' + outcome.report.localWrites + '. ' + (outcome.report.uploaded ? 'New cloud revision uploaded.' : 'No cloud upload needed.') + ' Revision: ' + outcome.report.revisionId)
    } else {
      setPending(outcome); setMessage('Review the comparison before synchronizing.')
    }
  }
  const begin = () => run(async () => {
    setPending(null); setChoices({}); setApprovedMode(undefined)
    handleOutcome(await syncNow())
  })
  const approve = () => run(async () => {
    if (!pending) return
    const selected = pending.plan.kind === 'first-sync' ? mode : approvedMode
    setApprovedMode(selected)
    handleOutcome(await syncNow({ fingerprint: pending.fingerprint, mode: selected, choices }))
  })
  useEffect(() => {
    if (pending) document.getElementById('cloud-sync-confirmation')?.scrollIntoView({ block: 'nearest' })
  }, [pending])
  const disabled = busy || unsaved
  const conflictReady = pending?.plan.kind === 'conflict' && pending.plan.conflicts.every(c =>
    !!choices[pending.plan.kind === 'conflict' ? pending.plan.choicePrefix + JSON.stringify(c.path) : ''])
  return <div className="saas-section">
    <div className="saas-card">
      <label className="saas-label"><Cloud size={16} /> Google Drive</label>
      <p className="saas-hint">Visible Neko-Tab folder in My Drive. Configuration files are not client-side encrypted. API keys, tokens and cached account data are excluded.</p>
      <p>{state ? 'Connected: ' + state.accountLabel : 'Not connected'}</p>
      {state?.folderId && <p className="saas-hint" style={{overflowWrap:'anywhere'}}>Folder ID: {state.folderId}</p>}
      {state?.folderId && <a href={'https://drive.google.com/drive/folders/' + encodeURIComponent(state.folderId)} target="_blank" rel="noreferrer"><ExternalLink size={14}/> Open sync folder</a>}
      <label className="saas-label">Web OAuth client ID (optional)</label>
      <input className="saas-input" value={clientId} disabled={busy} onChange={e => setClientId(e.target.value.trim())} placeholder="Use configured extension OAuth by default"/>
      <p className="saas-hint">For a registered web OAuth client, authorize this exact redirect URL: {redirectURL() || 'Identity unavailable'}</p>
      <button className="saas-btn-primary" disabled={busy} onClick={() => void run(async () => { await connectDrive(clientId); setMessage('Connected. Use Sync Now to establish your first baseline.') })}>{state ? 'Reconnect' : 'Connect Google Drive'}</button>
      {state && <button className="saas-btn-secondary" disabled={busy} onClick={() => void run(async () => { if (!window.confirm('Disconnect sync? Local and cloud files will be kept.')) return; await disconnectDrive(); setPending(null); setChoices({}); setApprovedMode(undefined); setMessage('Disconnected.') })}>Disconnect</button>}
    </div>
    {state && <div className="saas-card">
      <label className="saas-label">Synchronization</label>
      <label><input type="checkbox" checked={state.auto} disabled={busy || !!pending} onChange={e => void run(() => configureSync(state.scope, e.target.checked))}/> Automatic sync every 5 minutes (while an active new tab is open)</label>
      <p className="saas-hint">Theme, settings, Quick Links, aliases, RSS, startup and focus configuration are included.</p>
      <label><input type="checkbox" checked={state.scope.background} disabled={busy || !!pending} onChange={e => void run(() => configureSync({...state.scope, background:e.target.checked}, state.auto))}/> Background image</label>
      <label><input type="checkbox" checked={state.scope.scratchpad} disabled={busy || !!pending} onChange={e => void run(() => configureSync({...state.scope, scratchpad:e.target.checked}, state.auto))}/> Notes, checklist and journal</label>
      <p className="saas-hint">Last successful sync: {state.lastSynced ? new Date(state.lastSynced).toLocaleString() : 'Never'}</p>
      {unsaved && <p className="saas-hint">Save or discard other settings changes before syncing.</p>}
      <button className="saas-btn-primary" disabled={disabled} onClick={() => void begin()}><RefreshCw size={16}/> {busy ? 'Working…' : 'Sync Now'}</button>
      <button className="saas-btn-secondary" disabled={busy} onClick={() => void run(exportRecovery)}><Download size={16}/> Export latest local recovery snapshot</button>
    </div>}
    {pending && <div className="saas-card" id="cloud-sync-confirmation">
      {pending.plan.kind === 'first-sync' ? <>
        <label className="saas-label">First synchronization</label>
        <p className="saas-hint">Both devices have configuration. Review before applying any changes.</p>
        <select className="saas-input" value={mode} onChange={e => setMode(e.target.value as FirstSyncMode)}>
          <option value="merge">Smart merge (recommended)</option><option value="remote">Use cloud configuration</option><option value="local">Use local configuration</option>
        </select>
      </> : <>
        <label className="saas-label">Resolve {pending.plan.stage} conflicts</label>
        {pending.plan.conflicts.map(conflict => {
          const key = pending.plan.kind === 'conflict' ? pending.plan.choicePrefix + JSON.stringify(conflict.path) : ''
          return <div key={key} style={{ marginBottom: 12 }}>
            <strong>{conflict.path.join(' / ') || 'Configuration'}</strong>
            <p className="saas-hint">Base: {preview(conflict.base)}</p>
            <p className="saas-hint">{pending.plan.kind === 'conflict' && pending.plan.stage === 'cloud' ? 'Cloud A' : 'Local'}: {preview(conflict.local)}</p>
            <p className="saas-hint">{pending.plan.kind === 'conflict' && pending.plan.stage === 'cloud' ? 'Cloud B' : 'Cloud'}: {preview(conflict.remote)}</p>
            <select className="saas-input" value={choices[key] || ''} onChange={e => setChoices(old => ({ ...old, [key]: e.target.value as ConflictChoice }))}>
              <option value="">Choose a version</option><option value="local">Keep first version</option><option value="remote">Keep second version</option>
            </select>
          </div>
        })}
      </>}
      <button className="saas-btn-primary" disabled={disabled || (pending.plan.kind === 'conflict' && !conflictReady)} onClick={() => void approve()}>Confirm and sync</button>
      <button className="saas-btn-secondary" disabled={busy} onClick={() => { setPending(null); setChoices({}); setApprovedMode(undefined) }}>Cancel</button>
    </div>}
    {message && <p role={error ? 'alert' : 'status'} style={{ color: error ? 'var(--status-danger)' : 'var(--text-primary)', overflowWrap: 'anywhere' }}>{message}</p>}
  </div>
}
