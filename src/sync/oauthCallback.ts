import { DRIVE_SCOPE } from './providers/googleDrive.ts'

// Never put the callback URL, access token, or raw provider error description into logs or UI.
export function identityFailure(message?: string): Error {
  const text = (message || '').toLowerCase()
  if (/redirect_uri_mismatch|redirect uri mismatch|redirect.*(mismatch|not match)/.test(text)) return new Error('OAuth: redirect_uri_mismatch. Add the exact current redirect URI to the existing Google Web OAuth client.')
  if (/closed|cancel|did not approve|denied/.test(text)) return new Error('OAuth: authorization window closed or access denied. Check Google’s error page for redirect_uri_mismatch, or complete consent and verify the test user.')
  if (/interact(?:ion|ive)|not signed in|login required/.test(text)) return new Error('OAuth: interactive Google sign-in required. Click Connect or Reconnect.')
  if (/redirect/.test(text)) return new Error('OAuth: browser rejected the redirect. Check the exact authorized redirect URI.')
  if (/load|network|connect|timeout/.test(text)) return new Error('OAuth: authorization page could not load. Check network connectivity to Google.')
  return new Error('OAuth: browser identity request failed. Verify the client type, extension ID, and browser support.')
}
export function parseDriveCallback(response: string, redirect: string, state: string): { value: string; expiresAt: number } {
  let url: URL, expected: URL
  try { url = new URL(response); expected = new URL(redirect) }
  catch { throw new Error('OAuth: invalid callback URL.') }
  if (url.origin !== expected.origin || url.pathname !== expected.pathname) throw new Error('OAuth: callback redirect does not match the extension redirect URL.')
  const fragment = new URLSearchParams(url.hash.slice(1))
  const error = fragment.get('error') || url.searchParams.get('error')
  if (error) {
    if (error === 'access_denied') throw new Error('OAuth: access_denied. Check test-user access and grant Drive permission.')
    if (error === 'redirect_uri_mismatch') throw new Error('OAuth: redirect_uri_mismatch. Check the authorized redirect URI in Google Cloud.')
    if (error === 'invalid_client' || error === 'unauthorized_client') throw new Error('OAuth: invalid or unauthorized client. Check the OAuth client type and ID.')
    if (['login_required','interaction_required','consent_required','account_selection_required'].includes(error)) throw new Error('OAuth: Google requires interactive sign-in or consent. Click Reconnect.')
    throw new Error('OAuth: Google returned an authorization error.')
  }
  if (fragment.get('state') !== state) throw new Error('OAuth: state verification failed. Start a new authorization attempt.')
  const value = fragment.get('access_token')
  if (!value) throw new Error('OAuth: no access token in callback. Verify Web application client configuration.')
  const seconds = Number(fragment.get('expires_in'))
  if (!Number.isFinite(seconds) || seconds <= 0) throw new Error('OAuth: invalid or missing token expiration.')
  if (!fragment.get('scope')?.split(/\s+/).includes(DRIVE_SCOPE)) throw new Error('OAuth: Google Drive file scope was not granted. Grant Drive access during consent.')
  return { value, expiresAt: Date.now() + seconds * 1000 }
}

/** Only display a plain HTTPS callback URI, never a callback containing a token or query. */
export function safeRedirect(value:unknown):string{
  if(typeof value!=='string'||value.length>2048)return ''
  try{
    const u=new URL(value)
    return u.protocol==='https:'&&!u.username&&!u.password&&!u.search&&!u.hash?value:''
  }catch{return ''}
}
