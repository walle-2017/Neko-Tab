import { hasExtendedAppearance } from './appearance.ts'
import { equal, isObject, merge, resolveConflicts } from './merge.ts'
import type { Conflict, ConflictChoice, JsonObject, MergeResult } from './merge.ts'
import { RevisionGraph, mergeSelectedGroups, parseRevision } from './revisions.ts'
import type { Revision } from './revisions.ts'
import { isDefaultConfiguration } from './firstSync.ts'
import { buildStoragePatch } from './restore.ts'
import type { SyncScope } from './snapshot.ts'

export type FirstSyncMode = 'merge' | 'local' | 'remote'
export interface SyncBaseline { revisionId: string; scope: SyncScope; local: JsonObject }
export interface SyncInput {
  revisions: unknown[]
  baseline: SyncBaseline | null
  local: JsonObject
  scope: SyncScope
  afterRestore?: boolean
  mode?: FirstSyncMode
  choices?: Record<string, ConflictChoice>
}
export interface ConflictContext { base: JsonObject; local: JsonObject; remote: JsonObject }
export type SyncPlan =
  | { kind: 'first-sync'; local: JsonObject; remote: JsonObject; recommendedMode: 'merge' | 'remote'; afterRestore?: boolean }
  | { kind: 'conflict'; stage: 'cloud' | 'local'; conflicts: Conflict[]; choicePrefix: string; context: ConflictContext }
  | { kind: 'ready'; data: JsonObject; parents: string[]; publish: boolean; existingRevisionId?: string }

const allScope = { background: true, scratchpad: true, appearance:true }
const enabled = (scope: SyncScope) => [
  'settings','quickLinks','aliases','startupSites','startupEnabled','focusDuration','blockedSites','customBlockedSites',
  ...(scope.background ? ['background'] : []),
  ...(scope.scratchpad ? ['notes','checklist','journal'] : []),
]
const project = (data: JsonObject, keys: string[]) =>
  Object.fromEntries(Object.entries(data).filter(([key]) => keys.includes(key)))
const check = (data: JsonObject) => buildStoragePatch(data, { getItem: () => null }, allScope)
function resolve(result: MergeResult, prefix: string, choices: SyncInput['choices']): JsonObject | null {
  if (result.conflicts.some(c => !choices?.[prefix + JSON.stringify(c.path)])) return null
  const selected = Object.fromEntries(result.conflicts.map(c => {
    const key = JSON.stringify(c.path)
    return [key, choices?.[prefix + key]]
  })) as Record<string, ConflictChoice>
  const value = resolveConflicts(result, selected)
  if (!isObject(value)) throw new Error('Invalid merged root')
  return value
}

/** Reconcile order lists with merged membership without reviving deleted entities.
 * A missing category is not repaired silently: validation stops the transaction. */
function reconcileOrders(data: JsonObject): JsonObject {
  const result = structuredClone(data)
  function repair(order: unknown, ids: string[]): string[] {
    if (!Array.isArray(order)) throw new Error('Invalid order')
    const remaining = new Set(ids)
    const kept: string[] = []
    for (const id of order) if (typeof id === 'string' && remaining.delete(id)) kept.push(id)
    return [...kept, ...[...remaining].sort()]
  }
  const settings=result.settings
  if(isObject(settings)&&typeof settings.theme==='string'&&settings.theme.startsWith('custom-')&&isObject(settings.customThemes)&&!Object.hasOwn(settings.customThemes,settings.theme))settings.theme='carbon'
  const links = result.quickLinks
  if (isObject(links) && isObject(links.categories) && isObject(links.bookmarks) && isObject(links.bookmarkOrder)) {
    links.categoryOrder = repair(links.categoryOrder, Object.keys(links.categories))
    links.bookmarkOrder = Object.fromEntries(Object.keys(links.categories).map(id => {
      const ids = Object.entries(links.bookmarks as JsonObject).filter(([, b]) => isObject(b) && b.categoryId === id).map(([key]) => key)
      const previous = (links.bookmarkOrder as JsonObject)[id] ?? []
      return [id, repair(previous, ids)]
    }))
  }
  function repairList(value: unknown) {
    if (isObject(value as JsonObject)) {
      const list = value as JsonObject
      if (isObject(list.items)) list.order = repair(list.order, Object.keys(list.items))
    }
  }
  for (const group of ['aliases','startupSites','customBlockedSites','checklist']) repairList(result[group])
  if (isObject(result.settings)) repairList(result.settings.rssFeeds)
  return result
}

/** Pure planning only. No storage or network mutation occurs during first-sync or conflict prompts. */
export function planSync(input: SyncInput): SyncPlan {
  const { revisions, baseline, local, scope, mode, choices, afterRestore } = input
  if (!scope.appearance && revisions.some(raw=>hasExtendedAppearance(parseRevision(raw).data))) throw new Error('Cloud contains extended appearance settings. Upgrade all devices and enable extended appearance synchronization before syncing.')
  const graph = new RevisionGraph(revisions)
  for (const raw of revisions) check(parseRevision(raw).data)
  check(local)
  const heads = graph.heads()
  if (!heads.length) {
    if (baseline) throw new Error('Cloud history disappeared; reconnect explicitly before restoring')
    if (afterRestore && !mode) return { kind:'first-sync', local, remote:{}, recommendedMode:'merge', afterRestore:true }
    if (afterRestore && mode === 'remote') throw new Error('No cloud configuration to restore')
    return { kind: 'ready', data: local, parents: [], publish: true }
  }
  if (baseline) graph.get(baseline.revisionId)
  // Two simultaneous heads are supported; more complex histories must never be overwritten.
  if (heads.length > 2) throw new Error('More than two concurrent cloud versions; manual reconciliation required')
  let remote = graph.get(heads[0]).data
  if (heads.length === 2) {
    const bases = graph.commonAncestors(heads[0], heads[1])
    const result = bases.length === 0
      ? merge(undefined, remote, graph.get(heads[1]).data)
      : graph.mergePair(heads[0], heads[1])
    const prefix = 'cloud:' + heads.join(':') + ':'
    const resolved = resolve(result, prefix, choices)
    if (!resolved) return { kind: 'conflict', stage: 'cloud', conflicts: result.conflicts, choicePrefix: prefix, context:{base:bases.length === 1 ? graph.get(bases[0]).data : {},local:remote,remote:graph.get(heads[1]).data} }
    remote = reconcileOrders(resolved)
    check(remote)
  }
  const keys = enabled(scope)
  const previouslyEnabled = baseline ? enabled(baseline.scope) : []
  const localSelected = project(local, keys)
  const remoteSelected = project(remote, keys)
  if (!baseline && Object.keys(localSelected).length && Object.keys(remoteSelected).length &&
      !equal(localSelected, remoteSelected) && !mode) return { kind: 'first-sync', local: localSelected, remote: remoteSelected, recommendedMode: isDefaultConfiguration(localSelected) ? 'remote' : 'merge' }
  if (afterRestore && !mode) return {kind:'first-sync',local:localSelected,remote:remoteSelected,recommendedMode:'merge',afterRestore:true}
  let data: JsonObject
  if (afterRestore && mode === 'remote') {
    data = remote
  } else if ((!baseline || afterRestore) && mode === 'remote') {
    // Groups absent in the remote file have no cloud value to restore.
    data = { ...remote, ...Object.fromEntries(Object.entries(localSelected).filter(([key]) => !Object.hasOwn(remote, key))) }
  } else if ((!baseline || afterRestore) && mode === 'local') {
    data = { ...remote, ...localSelected }
  } else {
    // Never interpret an uninitialized storage group or a newly enabled group as deletion.
    const base = baseline ? project(baseline.local, previouslyEnabled.filter(key => keys.includes(key))) : {}
    const effectiveLocal = { ...Object.fromEntries(Object.entries(base).filter(([key]) => !Object.hasOwn(localSelected, key))), ...localSelected }
    const result = mergeSelectedGroups(base, effectiveLocal, remote, keys)
    const prefix = 'local:' + heads.join(':') + ':'
    const resolved = resolve(result, prefix, choices)
    if (!resolved) return { kind: 'conflict', stage: 'local', conflicts: result.conflicts, choicePrefix: prefix, context:{base,local:effectiveLocal,remote} }
    data = resolved
  }
  data = reconcileOrders(data)
  check(data)
  const publish = heads.length > 1 || !equal(data, remote)
  return { kind: 'ready', data, parents: heads, publish, existingRevisionId: publish ? undefined : heads[0] }
}

export function makeRevision(data: JsonObject, parents: string[], deviceId: string): Revision {
  return { format: 'neko-tab-cloud-sync', schemaVersion: 1, revisionId: crypto.randomUUID(), parents, deviceId, updatedAt: new Date().toISOString(), data }
}
