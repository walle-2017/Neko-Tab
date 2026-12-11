import { DRIVE_SCOPE } from './providers/googleDrive.ts'

/** Google native identity first. Other browsers can use a registered web OAuth client
 * with the exact redirect URL shown in Settings. Never persist access tokens. */
let webToken: { value: string; expiresAt: number; clientId: string } | null = null
export function redirectURL(): string {
  return typeof chrome !== 'undefined' && chrome.identity?.getRedirectURL
    ? chrome.identity.getRedirectURL() : ''
}
export async function driveToken(interactive: boolean, webClientId = ''): Promise<string | null> {
  if (typeof chrome === 'undefined' || !chrome.identity) return null
  const identity = chrome.identity
  if (!webClientId && identity.getAuthToken) {
    const token = await new Promise<string | null>(resolve => {
      identity.getAuthToken({ interactive, scopes: [DRIVE_SCOPE] }, result => {
        if (chrome.runtime.lastError) { resolve(null); return }
        if (typeof result === 'string') resolve(result)
        else if (result && typeof result === 'object' && 'token' in result) resolve(String(result.token || '') || null)
        else resolve(null)
      })
    })
    if (token) return token
  }
  if (!webClientId || !identity.launchWebAuthFlow || !redirectURL()) return null
  if (webToken?.clientId === webClientId && webToken.expiresAt > Date.now() + 60_000) return webToken.value
  const state = crypto.randomUUID()
  const params = new URLSearchParams({ client_id: webClientId, response_type: 'token', redirect_uri: redirectURL(), scope: DRIVE_SCOPE, state })
  if (!interactive) params.set('prompt', 'none')
  return new Promise(resolve => {
    identity.launchWebAuthFlow({ url: 'https://accounts.google.com/o/oauth2/v2/auth?' + params, interactive }, response => {
      if (chrome.runtime.lastError || !response) { resolve(null); return }
      try {
        const url = new URL(response)
        const expected = new URL(redirectURL())
        if (url.origin !== expected.origin || url.pathname !== expected.pathname) { resolve(null); return }
        const fragment = new URLSearchParams(url.hash.slice(1))
        const value = fragment.get('access_token')
        const seconds = Number(fragment.get('expires_in'))
        if (!value || fragment.get('state') !== state || !Number.isFinite(seconds) || seconds <= 0 ||
            !fragment.get('scope')?.split(' ').includes(DRIVE_SCOPE)) { resolve(null); return }
        webToken = { value, expiresAt: Date.now() + seconds * 1000, clientId: webClientId }
        resolve(value)
      } catch { resolve(null) }
    })
  })
}
export function forgetDriveToken(): void { webToken = null }
