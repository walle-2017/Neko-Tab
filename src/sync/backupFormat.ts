import { equal, isObject } from './merge.ts'
import type { JsonObject, Value } from './merge.ts'
import { readSnapshot } from './snapshot.ts'
import { buildStoragePatch } from './restore.ts'
import { isIconEntry, hasIconDimensions, quickLinkOrigins } from './faviconAsset.ts'
import type { FaviconEntry } from '../utils/faviconCache.ts'

export const ALL_BACKUP_SCOPE = { background:true, scratchpad:true, appearance:true }
export type BackupSource = 'manual' | 'before-cloud-sync' | 'before-import' | 'before-restore' | 'legacy'
export interface BackupRecord {
  format: 'neko-tab-backup'
  schemaVersion: 2
  id: string
  createdAt: string
  source: BackupSource
  coverage: 'full' | 'partial'
  data: JsonObject
  favicons?: FaviconEntry[]
}
export interface ParsedBackup { backup: BackupRecord; ignoredKeys: string[] }
export const BACKUP_KEYS = [
  'startpage-settings','startpage-bookmarks','neko-aliases','neko_startup_sites','neko_startup_enabled',
  'focus-duration-min','blocked-sites','custom-blocked-sites','neko-bg-image','neko-scratchpad','neko-checklist','neko-journal'
] as const
const SOURCES = ['manual','before-cloud-sync','before-import','before-restore','legacy']
const validate = (data: JsonObject) => buildStoragePatch(data, {getItem:()=>null}, ALL_BACKUP_SCOPE)

// Optional v2 extension; older readers ignore the top-level auxiliary property.
export const MAX_BACKUP_ICONS = 2000
const MAX_ICON_BYTES = 16 * 1024 * 1024
export function parseBackupIcons(raw: unknown, data: JsonObject): FaviconEntry[] {
  if (!Array.isArray(raw) || raw.length > MAX_BACKUP_ICONS) throw new Error('Invalid or oversized website icon backup')
  const allowed = quickLinkOrigins(data)
  const seen = new Set<string>()
  let bytes = 0
  return raw.map(entry => {
    if (!isIconEntry(entry) || !hasIconDimensions(entry.dataUrl) || !allowed.has(entry.origin) || seen.has(entry.origin))
      throw new Error('Invalid, duplicate or unrelated website icon in backup')
    seen.add(entry.origin)
    bytes += entry.dataUrl.length
    if (bytes > MAX_ICON_BYTES) throw new Error('Website icon backup exceeds size limit')
    return {origin:entry.origin,dataUrl:entry.dataUrl,sha256:entry.sha256,updatedAt:entry.updatedAt}
  })
}

export function makeBackup(data: JsonObject, source: BackupSource, coverage: BackupRecord['coverage'] = 'full'): BackupRecord {
  validate(data)
  return { format:'neko-tab-backup', schemaVersion:2, id:crypto.randomUUID(), createdAt:new Date().toISOString(),source,coverage,data }
}
export function captureBackup(storage: Pick<Storage,'getItem'>, source: BackupSource): BackupRecord {
  return makeBackup(readSnapshot(storage, ALL_BACKUP_SCOPE), source)
}
export function parseBackup(raw: unknown): ParsedBackup {
  if (!isObject(raw as Value)) throw new Error('Invalid backup file')
  const obj = raw as JsonObject
  if (obj.format === 'neko-tab-backup') {
    if (obj.schemaVersion !== 2 || typeof obj.id !== 'string' || !obj.id ||
        typeof obj.createdAt !== 'string' || !Number.isFinite(Date.parse(obj.createdAt)) ||
        typeof obj.source !== 'string' || !SOURCES.includes(obj.source) ||
        (obj.coverage !== 'full' && obj.coverage !== 'partial') || !isObject(obj.data))
      throw new Error('Unsupported or invalid backup format')
    validate(obj.data)
    return {backup:{format:'neko-tab-backup',schemaVersion:2,id:obj.id,createdAt:obj.createdAt,source:obj.source as BackupSource,coverage:obj.coverage,data:obj.data,...(Object.hasOwn(obj,'favicons') ? {favicons:parseBackupIcons(obj.favicons,obj.data)} : {})},ignoredKeys:[]}
  }
  if (Object.hasOwn(obj,'format')) throw new Error('Unrecognized backup format')
  // Previous recovery downloads stored a normalized local snapshot.
  if (isObject(obj.local) && isObject(obj.before) && typeof obj.at === 'string') {
    const backup = makeBackup(obj.local,'legacy','partial')
    if (Number.isFinite(Date.parse(obj.at))) backup.createdAt = obj.at
    return {backup,ignoredKeys:['legacy raw recovery fields']}
  }
  const ignoredKeys = Object.keys(obj).filter(key => !(BACKUP_KEYS as readonly string[]).includes(key))
  const data = readSnapshot({
    getItem: key => {
      if (!(BACKUP_KEYS as readonly string[]).includes(key) || !Object.hasOwn(obj,key)) return null
      const value = obj[key]
      if (value === null) return null
      if (typeof value !== 'string') throw new Error('Invalid legacy storage value: '+key)
      return value
    }
  },ALL_BACKUP_SCOPE)
  if (!Object.keys(data).length) throw new Error('No supported configuration in legacy backup')
  return {backup:makeBackup(data,'legacy','partial'),ignoredKeys}
}
export function backupPatch(record: BackupRecord, storage: Pick<Storage,'getItem'>): Map<string,string> {
  return buildStoragePatch(record.data, storage, ALL_BACKUP_SCOPE)
}
export interface Difference { path: string; kind: 'added'|'removed'|'changed' }
export function differences(before: Value, after: Value, path: string[] = []): Difference[] {
  if (equal(before,after)) return []
  if (isObject(before) && isObject(after)) {
    return [...new Set([...Object.keys(before),...Object.keys(after)])].sort().flatMap(key =>
      differences(Object.hasOwn(before,key)?before[key]:undefined,Object.hasOwn(after,key)?after[key]:undefined,[...path,key]))
  }
  return [{path:path.join(' / ') || 'Configuration',kind:before===undefined?'added':after===undefined?'removed':'changed'}]
}
export function appendHistory(history: BackupRecord[], record: BackupRecord): BackupRecord[] {
  if (history[0] && equal(history[0].data,record.data)) return history.slice(0,10)
  return [record,...history].slice(0,10)
}
