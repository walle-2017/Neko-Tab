import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseDriveCallback, identityFailure, safeRedirect } from '../../src/sync/oauthCallback.ts'
import { DRIVE_SCOPE } from '../../src/sync/providers/googleDrive.ts'

const redirect = 'https://example.chromiumapp.org/'
const state = 'nonce'
const callback = (overrides: Record<string,string> = {}) => redirect + '#' + new URLSearchParams({ state, access_token:'test-token', expires_in:'3600', scope:DRIVE_SCOPE, ...overrides })
test('valid callback parses token and expiration', () => {
  const result = parseDriveCallback(callback(), redirect, state)
  assert.equal(result.value,'test-token')
  assert.ok(result.expiresAt > Date.now())
})
test('wrong redirect and state are rejected', () => {
  assert.throws(() => parseDriveCallback(callback(), 'https://other.chromiumapp.org/', state), /redirect/)
  assert.throws(() => parseDriveCallback(callback({state:'wrong'}), redirect, state), /state/)
})
test('provider denial and missing permission produce distinct diagnostics', () => {
  assert.throws(() => parseDriveCallback(redirect+'?error=access_denied', redirect, state), /access_denied/)
  assert.throws(() => parseDriveCallback(callback({scope:'other'}), redirect, state), /scope/)
  assert.throws(() => parseDriveCallback(callback({expires_in:'0'}), redirect, state), /expiration/)
  assert.throws(() => parseDriveCallback(callback({access_token:''}), redirect, state), /no access token/)
})
test('browser diagnostics never expose callback contents or tokens', () => {
  assert.match(identityFailure('The user did not approve access').message,/denied/)
  assert.match(identityFailure('Could not load URL').message,/could not load/)
  assert.doesNotMatch(identityFailure('https://example/#access_token=secret').message,/secret/)
})

test('explicit redirect mismatch wins over generic denial; opaque errors do not claim a confirmed mismatch',()=>{
  assert.match(identityFailure('access denied: redirect_uri_mismatch').message,/^OAuth: redirect_uri_mismatch/)
  assert.match(identityFailure('The user did not approve access').message,/^OAuth: authorization window closed or access denied/)
  assert.match(identityFailure('interactive sign-in required').message,/interactive/)
  assert.throws(()=>parseDriveCallback(redirect+'?error=redirect_uri_mismatch',redirect,state),/redirect_uri_mismatch/)
})
test('only plain HTTPS redirect addresses are displayed',()=>{
  assert.equal(safeRedirect(redirect),redirect)
  assert.equal(safeRedirect(redirect+'#access_token=secret'),'')
  assert.equal(safeRedirect(redirect+'?code=secret'),'')
  assert.equal(safeRedirect('https://user:password@example.com/'),'')
})
