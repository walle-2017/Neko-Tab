/** Pure three-way merge. Missing keys represent deletion; arrays are atomic. */
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json }
export type JsonObject = { [key: string]: Json }
export type Value = Json | undefined
export interface Conflict {
  path: string[]
  base: Value
  local: Value
  remote: Value
}
export interface MergeResult {
  value: Value
  conflicts: Conflict[]
}
export function isObject(value: Value): value is JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}
const own = (obj: JsonObject, key: string): Value =>
  Object.prototype.hasOwnProperty.call(obj, key) ? obj[key] : undefined

export function equal(a: Value, b: Value): boolean {
  if (a === b) return true
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((value, i) => equal(value, b[i]))
  if (isObject(a) && isObject(b)) {
    const keys = Object.keys(a)
    return keys.length === Object.keys(b).length && keys.every(key => equal(a[key], own(b, key)))
  }
  return false
}

/** Merge compatible ordering constraints; contradictory moves remain a conflict. */
function mergeOrder(local: Value, remote: Value, path: string[]): string[] | null {
  const last = path[path.length - 1]
  if (last !== 'order' && last !== 'categoryOrder' && path[path.length - 2] !== 'bookmarkOrder') return null
  if (!Array.isArray(local) || !Array.isArray(remote) ||
      !local.every(id => typeof id === 'string') || !remote.every(id => typeof id === 'string')) return null
  const nodes = [...new Set([...local, ...remote])].sort()
  const edges = new Map(nodes.map(id => [id, new Set<string>()]))
  const incoming = new Map(nodes.map(id => [id, 0]))
  for (const order of [local, remote]) {
    for (let i = 1; i < order.length; i++) {
      const a = order[i - 1], b = order[i]
      const next = edges.get(a)!
      if (!next.has(b)) { next.add(b); incoming.set(b, incoming.get(b)! + 1) }
    }
  }
  const ready = nodes.filter(id => incoming.get(id) === 0)
  const output: string[] = []
  while (ready.length) {
    const id = ready.shift()!
    output.push(id)
    for (const next of edges.get(id)!) {
      incoming.set(next, incoming.get(next)! - 1)
      if (incoming.get(next) === 0) { ready.push(next); ready.sort() }
    }
  }
  return output.length === nodes.length ? output : null
}

/** Never use the provisional value for a destructive write until conflicts are resolved. */
export function merge(base: Value, local: Value, remote: Value, path: string[] = []): MergeResult {
  if (equal(local, remote)) return { value: local, conflicts: [] }
  if (equal(local, base)) return { value: remote, conflicts: [] }
  if (equal(remote, base)) return { value: local, conflicts: [] }
  if (isObject(local) && isObject(remote) && (base === undefined || isObject(base))) {
    const ancestor = base ?? {}
    const keys = new Set([...Object.keys(ancestor), ...Object.keys(local), ...Object.keys(remote)])
    const entries: [string, Json][] = []
    const conflicts: Conflict[] = []
    for (const key of keys) {
      const item = merge(own(ancestor, key), own(local, key), own(remote, key), [...path, key])
      if (item.value !== undefined) entries.push([key, item.value])
      conflicts.push(...item.conflicts)
    }
    return { value: Object.fromEntries(entries), conflicts }
  }
  const order = mergeOrder(local, remote, path)
  if (order !== null) return { value: order, conflicts: [] }
  return { value: local, conflicts: [{ path, base, local, remote }] }
}
export type ConflictChoice = 'local' | 'remote'
export function resolveConflicts(result: MergeResult, choices: Record<string, ConflictChoice>): Value {
  let value = result.value
  function replace(current: Value, path: string[], replacement: Value): Value {
    if (!path.length) return replacement
    const [key, ...rest] = path
    if (!isObject(current)) throw new Error('Invalid conflict path')
    const entries = Object.entries(current).filter(([k]) => k !== key)
    const next = replace(own(current, key), rest, replacement)
    if (next !== undefined) entries.push([key, next])
    return Object.fromEntries(entries)
  }
  for (const conflict of result.conflicts) {
    const key = JSON.stringify(conflict.path)
    const choice = Object.prototype.hasOwnProperty.call(choices, key) ? choices[key] : undefined
    if (choice !== 'local' && choice !== 'remote') throw new Error('Unresolved conflict: ' + key)
    value = replace(value, conflict.path, conflict[choice])
  }
  return value
}
