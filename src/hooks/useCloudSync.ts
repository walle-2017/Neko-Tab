import { useEffect } from 'react'
import { DEFAULT_INTERVAL_MS } from '../sync/snapshot'
import { getSyncState, syncNow } from '../sync/session'

/** Foreground scheduler. The legacy localStorage data is not accessible in a service worker.
 * Never prompt or initiate first sync automatically; the settings panel handles conflicts. */
export function useCloudSync() {
  useEffect(() => {
    let stopped = false
    const tick = async () => {
      if (stopped || document.visibilityState !== 'visible' || document.querySelector('.settings-overlay')) return
      const active = document.activeElement
      if (active instanceof HTMLElement && (active.matches('input,textarea,select') || active.isContentEditable)) return
      if (!navigator.locks) return
      try {
        await navigator.locks.request('neko-cloud-sync-scheduler', { ifAvailable: true }, async lock => {
          if (!lock || stopped) return
          const state = getSyncState()
          if (!state?.auto || !state.baseline || state.restorePending || state.lastResult?.status === 'waiting') return
          const last = Date.parse(state.lastSynced || '')
          if (Number.isFinite(last) && Date.now() - last < DEFAULT_INTERVAL_MS) return
          // Avoid repeated requests across tabs on failures and pending conflicts.
          const attemptKey = 'cloud-sync-last-attempt-v1'
          const lastAttempt = Number(localStorage.getItem(attemptKey) || 0)
          if (Date.now() - lastAttempt < DEFAULT_INTERVAL_MS) return
          localStorage.setItem(attemptKey, String(Date.now()))
          await syncNow(undefined, true)
        })
      } catch {
        // Preserve connection and local edits. Manual Sync Now reports the error.
      }
    }
    const onVisible = () => { if (document.visibilityState === 'visible') void tick() }
    const timer = window.setInterval(() => void tick(), DEFAULT_INTERVAL_MS)
    window.addEventListener('online', onVisible)
    document.addEventListener('visibilitychange', onVisible)
    void tick()
    return () => { stopped = true; clearInterval(timer); window.removeEventListener('online', onVisible); document.removeEventListener('visibilitychange', onVisible) }
  }, [])
}
