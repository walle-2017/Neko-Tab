import { merge } from './merge.ts'
import type { Json, JsonObject, MergeResult } from './merge.ts'

export interface Revision {
  format: 'neko-tab-cloud-sync'
  schemaVersion: 1
  revisionId: string
  parents: string[]
  deviceId: string
  updatedAt: string
  data: JsonObject
}
const idPattern = /^[a-zA-Z0-9_-]{1,100}$/
function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}
function validJson(value: unknown, depth = 0): value is Json {
  if (depth > 64) return false
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true
  if (typeof value === 'number') return Number.isFinite(value)
  if (Array.isArray(value)) return value.every(item => validJson(item, depth + 1))
  return record(value) && Object.values(value).every(item => validJson(item, depth + 1))
}
function validId(value: unknown): value is string {
  return typeof value === 'string' && idPattern.test(value)
}

/** Validates the envelope and JSON structure, not the per-setting schema. */
export function parseRevision(value: unknown): Revision {
  if (!record(value) || value.format !== 'neko-tab-cloud-sync' || value.schemaVersion !== 1)
    throw new Error('Unsupported cloud revision format')
  const { revisionId, parents, deviceId, updatedAt, data } = value
  if (!validId(revisionId) || !validId(deviceId) || !Array.isArray(parents) ||
    !parents.every(validId) || new Set(parents).size !== parents.length ||
    parents.includes(revisionId) || typeof updatedAt !== 'string' ||
    !Number.isFinite(Date.parse(updatedAt)) || !record(data) || !validJson(data))
    throw new Error('Invalid cloud revision')
  return { format: 'neko-tab-cloud-sync', schemaVersion: 1, revisionId, parents: [...parents], deviceId, updatedAt, data }
}

/** All history is retained in v1. Missing parents or duplicate IDs stop sync;
 * a damaged or partially listed history is never treated as an empty cloud. */
export class RevisionGraph {
  private readonly revisions = new Map<string, Revision>()
  private readonly children = new Map<string, string[]>()

  constructor(values: unknown[]) {
    for (const value of values) {
      const revision = parseRevision(value)
      if (this.revisions.has(revision.revisionId)) throw new Error('Duplicate revision ID')
      this.revisions.set(revision.revisionId, revision)
      this.children.set(revision.revisionId, [])
    }
    const degrees = new Map<string, number>()
    const queue: string[] = []
    for (const revision of this.revisions.values()) {
      degrees.set(revision.revisionId, revision.parents.length)
      if (!revision.parents.length) queue.push(revision.revisionId)
      for (const parent of revision.parents) {
        const children = this.children.get(parent)
        if (!children) throw new Error('Missing parent revision: ' + parent)
        children.push(revision.revisionId)
      }
    }
    let processed = 0
    for (let i = 0; i < queue.length; i++) {
      processed++
      for (const child of this.children.get(queue[i]) ?? []) {
        const next = (degrees.get(child) ?? 0) - 1
        degrees.set(child, next)
        if (!next) queue.push(child)
      }
    }
    if (processed !== this.revisions.size) throw new Error('Cyclic revision history')
  }

  get(id: string): Revision {
    const revision = this.revisions.get(id)
    if (!revision) throw new Error('Unknown revision: ' + id)
    return revision
  }

  heads(): string[] {
    return [...this.children.entries()].filter(([, children]) => !children.length).map(([id]) => id).sort()
  }

  ancestors(id: string): Set<string> {
    const result = new Set<string>()
    const queue = [id]
    for (let i = 0; i < queue.length; i++) {
      const current = queue[i]
      if (result.has(current)) continue
      result.add(current)
      queue.push(...this.get(current).parents)
    }
    return result
  }

  /** Most recent common ancestors by ancestry, never by wall-clock timestamps. */
  commonAncestors(a: string, b: string): string[] {
    const left = this.ancestors(a)
    const common = new Set([...this.ancestors(b)].filter(id => left.has(id)))
    return [...common].filter(id => !(this.children.get(id) ?? []).some(child => common.has(child))).sort()
  }

  mergePair(a: string, b: string): MergeResult {
    const bases = this.commonAncestors(a, b)
    if (bases.length !== 1) throw new Error('No unique common ancestor; explicit reconciliation required')
    return merge(this.get(bases[0]).data, this.get(a).data, this.get(b).data)
  }
}

/** Opt-out means retain the remote group unchanged, not delete it.
 * Caller must supply complete data for every enabled group and validate it before applying. */
export function mergeSelectedGroups(base: JsonObject, local: JsonObject, remote: JsonObject, enabled: readonly string[]): MergeResult {
  const keys = new Set(enabled)
  const select = (data: JsonObject): JsonObject =>
    Object.fromEntries(Object.entries(data).filter(([key]) => keys.has(key)))
  const result = merge(select(base), select(local), select(remote))
  return {
    value: { ...Object.fromEntries(Object.entries(remote).filter(([key]) => !keys.has(key))), ...result.value as JsonObject },
    conflicts: result.conflicts,
  }
}
