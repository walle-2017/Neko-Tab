import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseDriveCallback, identityFailure } from '../../src/sync/oauthCallback.ts'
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
