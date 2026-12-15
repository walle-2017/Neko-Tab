import type { JsonObject } from './merge.ts'
import { iconHash, readIcon, saveIcon } from '../utils/faviconCache.ts'
import type { FaviconEntry } from '../utils/faviconCache.ts'
import { faviconOrigin } from '../utils/favicon.ts'
import type { GoogleDrive } from './providers/googleDrive.ts'

const BATCH_SIZE = 40
const MAX_DATA_URL = 48 * 1024
export function quickLinkOrigins(data: JsonObject): Set<string> {
  const group = data.quickLinks
  const origins = new Set<string>()
  if (!group || typeof group !== 'object' || Array.isArray(group)) return origins
  const bookmarks = group.bookmarks
  if (!bookmarks || typeof bookmarks !== 'object' || Array.isArray(bookmarks)) return origins
  for (const value of Object.values(bookmarks)) {
    if (!value || typeof value !== 'object' || Array.isArray(value) || typeof value.url !== 'string') continue
    const origin = faviconOrigin(value.url)
    if (origin) origins.add(origin)
  }
  return origins
}
export function isIconEntry(value: unknown): value is FaviconEntry {
  if (!value || typeof value !== 'object') return false
  const v = value as FaviconEntry
  return typeof v.origin === 'string' && v.origin.length <= 2048 && faviconOrigin(v.origin) === v.origin &&
    typeof v.dataUrl === 'string' && v.dataUrl.length <= MAX_DATA_URL &&
    /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(v.dataUrl) &&
    typeof v.sha256 === 'string' && /^[a-f0-9]{64}$/.test(v.sha256) &&
    Number.isFinite(v.updatedAt) && v.updatedAt >= 0
}
export function hasIconDimensions(dataUrl: string): boolean {
  try {
    const bytes = atob(dataUrl.split(',')[1])
    return bytes.length >= 24 && bytes.slice(12,16) === 'IHDR' &&
      [...bytes.slice(16,24)].map(c=>c.charCodeAt(0)).join(',') === '0,0,0,64,0,0,0,64'
  } catch { return false }
}
export async function validateRasterIcon(entry: FaviconEntry): Promise<void> {
  if (!isIconEntry(entry) || !hasIconDimensions(entry.dataUrl) || await iconHash(entry.dataUrl) !== entry.sha256)
    throw new Error('Invalid website icon format, dimensions or checksum')
  const img = new Image()
  img.src = entry.dataUrl
  await img.decode()
  if (img.naturalWidth !== 64 || img.naturalHeight !== 64) throw new Error('Invalid website icon dimensions')
}
export async function decodeIconBatch(raw: unknown): Promise<FaviconEntry[]> {
  if (!raw || typeof raw !== 'object') throw new Error('Invalid favicon bundle')
  const v = raw as {format?:unknown;schemaVersion?:unknown;entries?:unknown}
  if (v.format !== 'neko-tab-favicons' || v.schemaVersion !== 1 || !Array.isArray(v.entries) || v.entries.length > BATCH_SIZE) throw new Error('Invalid favicon bundle')
  const entries: FaviconEntry[] = []
  for (const entry of v.entries) {
    if (!isIconEntry(entry) || await iconHash(entry.dataUrl) !== entry.sha256) throw new Error('Invalid favicon checksum or format')
    entries.push({origin:entry.origin,dataUrl:entry.dataUrl,sha256:entry.sha256,updatedAt:entry.updatedAt})
  }
  return entries
}
export function missingIconEntries(local: FaviconEntry[], remote: Set<string>): FaviconEntry[] {
  const seen = new Set(remote)
  return local.filter(entry=>{
    if (!isIconEntry(entry) || seen.has(entry.origin)) return false
    seen.add(entry.origin)
    return true
  })
}
// Immutable append-only batches: never overwrite another device's bundle or config revisions.
// Cache only the current account/folder's bounded recent batch bodies in memory.
const cache = new Map<string,FaviconEntry[]>()
let cacheScope = ''
export async function syncFaviconAssets(drive: GoogleDrive, accountId: string, folderId: string, data: JsonObject): Promise<void> {
  const origins = quickLinkOrigins(data)
  if (!origins.size) return
  const scope = accountId+'/'+folderId
  if (cacheScope !== scope) {cache.clear();cacheScope=scope}
  const files = await drive.listFaviconBatches(folderId)
  const remote = new Set<string>()
  for (const file of files.sort((a,b)=>a.id.localeCompare(b.id))) {
    const key = file.id+':'+(file.version || '')+':'+(file.md5Checksum || '')
    let entries = file.version || file.md5Checksum ? cache.get(key) : undefined
    if (!entries) {
      entries = await decodeIconBatch(await drive.readRevision(file.id))
      if (file.version || file.md5Checksum) {
        if (cache.size >= 128) cache.delete(cache.keys().next().value!)
        cache.set(key,entries)
      }
    }
    for (const entry of entries) {
      if (!origins.has(entry.origin) || remote.has(entry.origin)) continue
      try { await validateRasterIcon(entry) } catch { continue }
      remote.add(entry.origin)
      if (!await readIcon(entry.origin)) await saveIcon(entry)
    }
  }
  const local: FaviconEntry[] = []
  for (const origin of origins) {
    const entry = await readIcon(origin)
    if (entry) local.push(entry)
  }
  const missing = missingIconEntries(local,remote)
  for (let i=0;i<missing.length;i+=BATCH_SIZE) {
    await drive.writeFaviconBatch(folderId,missing.slice(i,i+BATCH_SIZE))
  }
}
