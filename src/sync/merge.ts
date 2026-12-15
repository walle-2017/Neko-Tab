/** Pure three-way merge. Missing keys represent deletion; supported order arrays have explicit merge rules. */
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
function mergeOrder(base: Value, local: Value, remote: Value, path: string[]): string[] | null {
  const last = path[path.length - 1]
  if (last !== 'order' && last !== 'categoryOrder' && path[path.length - 2] !== 'bookmarkOrder') return null
  if (!Array.isArray(local) || !Array.isArray(remote) ||
      !local.every(id => typeof id === 'string') || !remote.every(id => typeof id === 'string')) return null
  // Compare relative positions against the common ancestor for Quick Links.
  // A changed pair outranks an unchanged pair; conflicting placements of new
  // entries or cycles still require a choice. Bound pairwise work.
  const quickLinksOrder = path[0] === 'quickLinks' &&
    (path.length === 2 && last === 'categoryOrder' || path.length === 3 && path[1] === 'bookmarkOrder')
  if (quickLinksOrder && Array.isArray(base) && base.every(id=>typeof id==='string')) {
    return mergeQuickLinkOrder(base,local,remote)
  }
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

function mergeQuickLinkOrder(base: string[], local: string[], remote: string[]): string[] | null {
  const nodes = [...new Set([...local,...remote])].sort()
  if (nodes.length > 500 || [base,local,remote].some(order=>new Set(order).size !== order.length)) return null
  const positions = (order:string[]) => new Map(order.map((id,i)=>[id,i]))
  const [b,l,r] = [base,local,remote].map(positions)
  const relation = (p:Map<string,number>,a:string,z:string) => p.has(a) && p.has(z) ? p.get(a)! < p.get(z)! : undefined
  const edges = new Map(nodes.map(id=>[id,new Set<string>()]))
  const incoming = new Map(nodes.map(id=>[id,0]))
  for (let i=0;i<nodes.length;i++) for(let j=i+1;j<nodes.length;j++) {
    const a=nodes[i], z=nodes[j]
    const old=relation(b,a,z), left=relation(l,a,z), right=relation(r,a,z)
    let chosen: boolean | undefined
    if (left === right) chosen=left
    else if (left === undefined) chosen=right
    else if (right === undefined) chosen=left
    else if (old === undefined) return null // same new item placed differently
    else chosen=left===old ? right : left
    if (chosen === undefined) continue
    const [from,to]=chosen ? [a,z] : [z,a]
    edges.get(from)!.add(to)
    incoming.set(to,incoming.get(to)!+1)
  }
  // Stable tie-break for independent additions. Membership is reconciled by engine.ts,
  // so neither this ordering nor a selected ordering can resurrect a deleted link.
  const ready=nodes.filter(id=>incoming.get(id)===0)
  const result:string[]=[]
  while(ready.length){
    const id=ready.shift()!
    result.push(id)
    for(const next of edges.get(id)!){
      incoming.set(next,incoming.get(next)!-1)
      if(incoming.get(next)===0){ready.push(next);ready.sort()}
    }
  }
  return result.length===nodes.length ? result : null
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
  const order = mergeOrder(base, local, remote, path)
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
