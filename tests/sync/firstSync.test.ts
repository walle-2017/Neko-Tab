import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DEFAULT_CATEGORIES, DEFAULT_SETTINGS } from '../../src/config/defaults.ts'
import { isDefaultConfiguration } from '../../src/sync/firstSync.ts'
import { readSnapshot } from '../../src/sync/snapshot.ts'
import { planSync } from '../../src/sync/engine.ts'
import type { JsonObject } from '../../src/sync/merge.ts'

const scope = { background: true, scratchpad: true }
function snapshot(overrides: Record<string, unknown> = {}) {
  const raw: Record<string, unknown> = {
    'startpage-settings': DEFAULT_SETTINGS, 'startpage-bookmarks': DEFAULT_CATEGORIES,
    'neko-aliases': [], 'neko_startup_sites': [], 'neko_startup_enabled': false,
    'focus-duration-min': 25, 'blocked-sites': [], 'custom-blocked-sites': [],
    'neko-bg-image': '', 'neko-scratchpad': '', 'neko-journal': {},
    'neko-checklist': [{id:'random-id', text:'', done:false}], ...overrides
  }
  return readSnapshot({getItem: key => Object.hasOwn(raw,key) ? JSON.stringify(raw[key]) : null},scope)
}
function plan(local: JsonObject) {
  return planSync({local, scope, baseline:null, revisions:[{
    format:'neko-tab-cloud-sync',schemaVersion:1,revisionId:'cloud',parents:[],
    deviceId:'device',updatedAt:'2026-12-11T00:00:00Z',data:{settings:{theme:'nord'}}
  }]})
}
test('fresh installation with initialized defaults recommends cloud without applying', () => {
  const local = snapshot()
  assert.equal(isDefaultConfiguration(local), true)
  const result = plan(local)
  assert.equal(result.kind, 'first-sync')
  assert.equal(result.recommendedMode, 'remote')
})
test('custom settings or explicit deletion of default bookmarks recommends merge', () => {
  for (const local of [
    snapshot({'startpage-settings': {...DEFAULT_SETTINGS,theme:'paper'}}),
    snapshot({'startpage-bookmarks': []}),
    snapshot({'startpage-bookmarks': [...DEFAULT_CATEGORIES].reverse()}),
    snapshot({'neko-scratchpad':'my notes'}),
    snapshot({'neko-bg-image':'custom image'}),
    snapshot({'neko-checklist':[{id:'random-id',text:'task',done:false}]})
  ]) {
    assert.equal(isDefaultConfiguration(local), false)
    const result = plan(local)
    assert.equal(result.kind,'first-sync')
    assert.equal(result.recommendedMode,'merge')
  }
})
test('uninitialized groups and empty default checklist are not customization', () => {
  assert.equal(isDefaultConfiguration({}),true)
  assert.equal(isDefaultConfiguration(snapshot({'neko-checklist':[]})),true)
})
test('explicit first-sync choice still controls the actual plan', () => {
  const local = snapshot()
  const result = planSync({local,scope,baseline:null,mode:'remote',revisions:[{
    format:'neko-tab-cloud-sync',schemaVersion:1,revisionId:'cloud',parents:[],
    deviceId:'device',updatedAt:'2026-12-11T00:00:00Z',data:{settings:{theme:'nord'}}
  }]})
  assert.equal(result.kind,'ready')
  assert.equal((result.data.settings as JsonObject).theme,'nord')
})
