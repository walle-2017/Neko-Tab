import { DRIVE_SCOPE } from './providers/googleDrive.ts'
import { parseDriveCallback, identityFailure } from './oauthCallback.ts'

/** Google native identity first. Other browsers can use a registered web OAuth client
 * with the exact redirect URL shown in Settings. Never persist access tokens. */
let webToken: { value: string; expiresAt: number; clientId: string } | null = null
export function redirectURL(): string {
  return typeof chrome !== 'undefined' && chrome.identity?.getRedirectURL
    ? chrome.identity.getRedirectURL() : ''
}
export async function driveToken(interactive: boolean, webClientId = ''): Promise<string | null> {
  if (typeof chrome === 'undefined' || !chrome.identity) throw new Error('OAuth: browser identity API unavailable. Check the extension installation.')
  const identity = chrome.identity
  const clientId = webClientId.trim()
  if (!clientId) {
    if (!chrome.runtime.getManifest().oauth2?.client_id) throw new Error('OAuth: no built-in client ID. Enter your Web OAuth client ID.')
    if (!identity.getAuthToken) throw new Error('OAuth: native Google sign-in is unavailable in this browser. Configure a Web OAuth client ID.')
    return new Promise<string>((resolve, reject) => {
      identity.getAuthToken({ interactive, scopes: [DRIVE_SCOPE] }, result => {
        if (chrome.runtime.lastError) { reject(identityFailure(chrome.runtime.lastError.message)); return }
        if (typeof result === 'string' && result) { resolve(result); return }
        if (result && typeof result === 'object' && 'token' in result && result.token) { resolve(String(result.token)); return }
        reject(new Error('OAuth: native sign-in returned no access token. Reconnect Google Drive.'))
      })
    })
  }
  if (!/^[a-zA-Z0-9-]+\.apps\.googleusercontent\.com$/.test(clientId)) throw new Error('OAuth: invalid client ID format. Copy the complete Client ID ending in .apps.googleusercontent.com.')
  const redirect = redirectURL()
  if (!identity.launchWebAuthFlow || !redirect) throw new Error('OAuth: web authentication or redirect URL unavailable in this browser.')
  if (!interactive && webToken?.clientId === clientId && webToken.expiresAt > Date.now() + 60_000) return webToken.value
  const state = crypto.randomUUID()
  const params = new URLSearchParams({ client_id: clientId, response_type: 'token', redirect_uri: redirect, scope: DRIVE_SCOPE, state })
  if (!interactive) params.set('prompt', 'none')
  else params.set('prompt', 'select_account')
  return new Promise((resolve, reject) => {
    identity.launchWebAuthFlow({ url: 'https://accounts.google.com/o/oauth2/v2/auth?' + params, interactive }, response => {
      if (chrome.runtime.lastError) { reject(identityFailure(chrome.runtime.lastError.message)); return }
      if (!response) { reject(new Error('OAuth: browser returned no authorization callback. Check Google’s error page for redirect_uri_mismatch or complete consent and retry.')); return }
      try {
        const parsed = parseDriveCallback(response, redirect, state)
        webToken = { ...parsed, clientId }
        resolve(parsed.value)
      } catch (error) { reject(error) }
    })
  })
}
export function forgetDriveToken(): void { webToken = null }
