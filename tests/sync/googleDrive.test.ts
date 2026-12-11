import assert from 'node:assert/strict'
import { test } from 'node:test'
import { GoogleDrive } from '../../src/sync/providers/googleDrive.ts'

const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } })
test('list reads every page using the scoped access token', async () => {
  const calls: URL[] = []
  const drive = new GoogleDrive(async () => 'test-token', async (url, init) => {
    const parsed = new URL(String(url))
    calls.push(parsed)
    assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer test-token')
    return json(parsed.searchParams.has('pageToken') ? { files: [{ id: 'b', name: 'B' }] } : { files: [{ id: 'a', name: 'A' }], nextPageToken: 'next' })
  })
  assert.equal((await drive.listRevisions('folder')).length, 2)
  assert.equal(calls.length, 2)
})
test('create visible folder only when none exists', async () => {
  const drive = new GoogleDrive(async () => 'token', async (_url, init) => {
    if (init?.method === 'POST') {
      const body = JSON.parse(String(init.body))
      assert.equal(body.name, 'Neko-Tab')
      assert.equal(body.parents, undefined)
      return json({ id: 'visible', name: 'Neko-Tab' })
    }
    return json({ files: [] })
  })
  assert.equal((await drive.createFolder()).id, 'visible')
})
test('ambiguous folders are never silently selected', async () => {
  const drive = new GoogleDrive(async () => 'token', async () => json({ files: [{ id: 'a' }, { id: 'b' }] }))
  await assert.rejects(drive.createFolder(), /Multiple/)
})
test('revision uses immutable multipart POST', async () => {
  const drive = new GoogleDrive(async () => 'token', async (url, init) => {
    assert.match(String(url), /uploadType=multipart/)
    assert.equal(init?.method, 'POST')
    assert.match(String(init?.body), /revision-abc.json/)
    return json({ id: 'new' })
  })
  assert.equal((await drive.writeRevision('folder','abc',{ theme:'nord' })).id, 'new')
})
test('failed authorization stops requests', async () => {
  const drive = new GoogleDrive(async () => null, async () => { throw new Error('unexpected fetch') })
  await assert.rejects(drive.findFolders(), /authorization required/)
})
test('incomplete listing stops synchronization', async () => {
  const drive = new GoogleDrive(async () => 'token', async () => json({ incompleteSearch: true }))
  await assert.rejects(drive.listRevisions('folder'), /Incomplete/)
})

test('default fetch preserves the browser global receiver', async () => {
  const original = globalThis.fetch
  try {
    globalThis.fetch = function (this: typeof globalThis, url, init) {
      // Browser Web IDL methods reject an unrelated receiver.
      assert.equal(this, globalThis, 'fetch must be called with its global receiver')
      assert.match(String(url), /drive\/v3\/about/)
      assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer test-token')
      return Promise.resolve(json({ user: { permissionId: 'account-id', emailAddress: 'test@example.test' } }))
    }
    const drive = new GoogleDrive(async () => 'test-token')
    assert.equal((await drive.account()).permissionId, 'account-id')
  } finally {
    globalThis.fetch = original
  }
})
