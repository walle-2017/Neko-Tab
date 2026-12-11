import { equal, isObject, merge, resolveConflicts } from './merge.ts'
import type { Conflict, ConflictChoice, JsonObject, MergeResult } from './merge.ts'
import { RevisionGraph, mergeSelectedGroups, parseRevision } from './revisions.ts'
import type { Revision } from './revisions.ts'
import { buildStoragePatch } from './restore.ts'
import type { SyncScope } from './snapshot.ts'

export type FirstSyncMode = 'merge' | 'local' | 'remote'
export interface SyncBaseline { revisionId: string; scope: SyncScope; local: JsonObject }
export interface SyncInput {
  revisions: unknown[]
  baseline: SyncBaseline | null
  local: JsonObject
  scope: SyncScope
  mode?: FirstSyncMode
  choices?: Record<string, ConflictChoice>
}
export type SyncPlan =
  | { kind: 'first-sync'; local: JsonObject; remote: JsonObject }
  | { kind: 'conflict'; stage: 'cloud' | 'local'; conflicts: Conflict[]; choicePrefix: string }
  | { kind: 'ready'; data: JsonObject; parents: string[]; publish: boolean; existingRevisionId?: string }

const allScope = { background: true, scratchpad: true }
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

/** Pure planning only. No storage or network mutation occurs during first-sync or conflict prompts. */
export function planSync(input: SyncInput): SyncPlan {
  const { revisions, baseline, local, scope, mode, choices } = input
  const graph = new RevisionGraph(revisions)
  for (const raw of revisions) check(parseRevision(raw).data)
  check(local)
  const heads = graph.heads()
  if (!heads.length) {
    if (baseline) throw new Error('Cloud history disappeared; reconnect explicitly before restoring')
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
    if (!resolved) return { kind: 'conflict', stage: 'cloud', conflicts: result.conflicts, choicePrefix: prefix }
    remote = resolved
    check(remote)
  }
  const keys = enabled(scope)
  const previouslyEnabled = baseline ? enabled(baseline.scope) : []
  const localSelected = project(local, keys)
  const remoteSelected = project(remote, keys)
  if (!baseline && Object.keys(localSelected).length && Object.keys(remoteSelected).length &&
      !equal(localSelected, remoteSelected) && !mode) return { kind: 'first-sync', local: localSelected, remote: remoteSelected }
  let data: JsonObject
  if (!baseline && mode === 'remote') {
    // Groups absent in the remote file have no cloud value to restore.
    data = { ...remote, ...Object.fromEntries(Object.entries(localSelected).filter(([key]) => !Object.hasOwn(remote, key))) }
  } else if (!baseline && mode === 'local') {
    data = { ...remote, ...localSelected }
  } else {
    // Never interpret an uninitialized storage group or a newly enabled group as deletion.
    const base = baseline ? project(baseline.local, previouslyEnabled.filter(key => keys.includes(key))) : {}
    const effectiveLocal = { ...Object.fromEntries(Object.entries(base).filter(([key]) => !Object.hasOwn(localSelected, key))), ...localSelected }
    const result = mergeSelectedGroups(base, effectiveLocal, remote, keys)
    const prefix = 'local:' + heads.join(':') + ':'
    const resolved = resolve(result, prefix, choices)
    if (!resolved) return { kind: 'conflict', stage: 'local', conflicts: result.conflicts, choicePrefix: prefix }
    data = resolved
  }
  check(data)
  const publish = heads.length > 1 || !equal(data, remote)
  return { kind: 'ready', data, parents: heads, publish, existingRevisionId: publish ? undefined : heads[0] }
}

export function makeRevision(data: JsonObject, parents: string[], deviceId: string): Revision {
  return { format: 'neko-tab-cloud-sync', schemaVersion: 1, revisionId: crypto.randomUUID(), parents, deviceId, updatedAt: new Date().toISOString(), data }
}
