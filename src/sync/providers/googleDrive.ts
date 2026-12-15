import type { JsonObject } from '../merge.ts'
import { verifyBackgroundAsset } from '../backgroundAsset.ts'

import type { FaviconEntry } from '../../utils/faviconCache.ts'

export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file'
const API = 'https://www.googleapis.com/drive/v3'
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3'
const FOLDER_MIME = 'application/vnd.google-apps.folder'
const FOLDER_MARKER = 'neko-tab-cloud-sync-v1'
const escapeQuery = (value: string) => value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")

export interface DriveFile {
  id: string
  name: string
  appProperties?: Record<string, string>
  version?: string
  md5Checksum?: string
}
interface DriveList {
  files?: DriveFile[]
  nextPageToken?: string
  incompleteSearch?: boolean
}
export interface DriveAccount {
  permissionId: string
  emailAddress?: string
  displayName?: string
}

/** No token persistence, file replacement or broad Drive permissions.
 * Account binding, revision validation and first-sync confirmation belong to the caller. */
export class GoogleDrive {
  private readonly getToken: () => Promise<string | null>
  private readonly request: typeof fetch
  constructor(getToken: () => Promise<string | null>, request: typeof fetch = (input, init) => globalThis.fetch(input, init)) {
    this.getToken = getToken
    this.request = request
  }

  private async call<T>(url: string, init: RequestInit = {}): Promise<T> {
    const token = await this.getToken()
    if (!token) throw new Error('Google Drive authorization required')
    const headers = new Headers(init.headers)
    headers.set('Authorization', 'Bearer ' + token)
    const response = await this.request(url, { ...init, headers, cache: 'no-store', redirect: 'error' })
    if (!response.ok) throw new Error('Google Drive request failed (HTTP ' + response.status + ')')
    return await response.json() as T
  }

  async account(): Promise<DriveAccount> {
    const result = await this.call<{ user: DriveAccount }>(API + '/about?fields=user(permissionId,emailAddress,displayName)')
    if (!result.user?.permissionId) throw new Error('Unable to identify Google Drive account')
    return result.user
  }

  private async list(query: string): Promise<DriveFile[]> {
    const files: DriveFile[] = []
    const seen = new Set<string>()
    let pageToken = ''
    do {
      const params = new URLSearchParams({ q: query, spaces: 'drive', pageSize: '100', fields: 'nextPageToken,incompleteSearch,files(id,name,appProperties,version,md5Checksum)' })
      if (pageToken) params.set('pageToken', pageToken)
      const page = await this.call<DriveList>(API + '/files?' + params)
      if (page.incompleteSearch) throw new Error('Incomplete Drive search; retry before syncing')
      files.push(...(page.files ?? []))
      pageToken = page.nextPageToken ?? ''
      if (pageToken && seen.has(pageToken)) throw new Error('Repeated Drive page token')
      if (pageToken) seen.add(pageToken)
    } while (pageToken)
    return files
  }

  async findFolders(): Promise<DriveFile[]> {
    return this.list("trashed = false and mimeType = '" + FOLDER_MIME + "' and appProperties has { key='nekoSync' and value='" + FOLDER_MARKER + "' }")
  }

  /** Only call after first-sync confirmation and after checking for existing folders. */
  async createFolder(): Promise<DriveFile> {
    const existing = await this.findFolders()
    if (existing.length > 1) throw new Error('Multiple Neko-Tab folders found; select explicitly')
    if (existing.length === 1) return existing[0]
    return this.call<DriveFile>(API + '/files?fields=id,name,appProperties', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Neko-Tab', mimeType: FOLDER_MIME, appProperties: { nekoSync: FOLDER_MARKER } })
    })
  }

  async listRevisions(folderId: string): Promise<DriveFile[]> {
    return this.list("trashed = false and '" + escapeQuery(folderId) + "' in parents and appProperties has { key='nekoRevision' and value='1' }")
  }

  async readRevision(fileId: string): Promise<unknown> {
    return this.call<unknown>(API + '/files/' + encodeURIComponent(fileId) + '?alt=media')
  }

  /** Advisory index only: readers must always enumerate the revision files.
   * A concurrent writer may leave this index stale. Never overwrite revision data. */
  async writeCurrentIndex(folderId: string, revisionId: string): Promise<void> {
    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(revisionId)) throw new Error('Invalid index revision ID')
    const query = "trashed = false and '" + escapeQuery(folderId) + "' in parents and appProperties has { key='nekoIndex' and value='1' }"
    const matches = await this.list(query)
    if (matches.length > 1) throw new Error('Multiple advisory index files; retained unchanged')
    const data = { format:'neko-tab-current-index', schemaVersion:1, revisionId, updatedAt:new Date().toISOString() }
    if (matches.length === 1) {
      await this.call<DriveFile>(UPLOAD+'/files/'+encodeURIComponent(matches[0].id)+'?uploadType=media&fields=id,name', {
        method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)
      })
      return
    }
    const boundary = 'neko_index_' + crypto.randomUUID()
    const metadata = { name:'current.json', mimeType:'application/json', parents:[folderId], appProperties:{nekoIndex:'1'} }
    const body = ['--'+boundary,'Content-Type: application/json; charset=UTF-8','',JSON.stringify(metadata),
      '--'+boundary,'Content-Type: application/json; charset=UTF-8','',JSON.stringify(data),'--'+boundary+'--',''].join('\r\n')
    await this.call<DriveFile>(UPLOAD+'/files?uploadType=multipart&fields=id,name', {
      method:'POST',headers:{'Content-Type':'multipart/related; boundary='+boundary},body
    })
  }

  /** Content-addressed asset. Concurrent creators may leave duplicates, never deleted automatically. */
  async ensureBackgroundAsset(folderId: string, value: string, hash: string): Promise<string> {
    if (!/^[a-f0-9]{64}$/.test(hash)) throw new Error('Invalid asset hash')
    const query = "trashed = false and '" + escapeQuery(folderId) + "' in parents and appProperties has { key='nekoAsset' and value='1' } and appProperties has { key='assetHash' and value='" + hash + "' }"
    const matches = (await this.list(query)).sort((a,b)=>a.id.localeCompare(b.id))
    if (matches.length) {
      await verifyBackgroundAsset(await this.readRevision(matches[0].id),hash)
      return matches[0].id
    }
    const boundary = 'neko_asset_' + crypto.randomUUID()
    const metadata = {name:'asset-'+hash+'.json',mimeType:'application/json',parents:[folderId],appProperties:{nekoAsset:'1',assetHash:hash}}
    const payload = {format:'neko-tab-background',schemaVersion:1,sha256:hash,value}
    const body = ['--'+boundary,'Content-Type: application/json; charset=UTF-8','',JSON.stringify(metadata),
      '--'+boundary,'Content-Type: application/json; charset=UTF-8','',JSON.stringify(payload),'--'+boundary+'--',''].join('\r\n')
    const result=await this.call<DriveFile>(UPLOAD+'/files?uploadType=multipart&fields=id,name', {
      method:'POST',headers:{'Content-Type':'multipart/related; boundary='+boundary},body
    })
    if(!result.id)throw new Error('Missing uploaded asset ID')
    return result.id
  }

  async listFaviconBatches(folderId: string): Promise<DriveFile[]> {
    return this.list("trashed = false and '" + escapeQuery(folderId) + "' in parents and appProperties has { key='nekoFavicons' and value='1' }")
  }

  async writeFaviconBatch(folderId: string, entries: FaviconEntry[]): Promise<DriveFile> {
    if (!entries.length || entries.length > 40) throw new Error('Invalid favicon batch size')
    const id = crypto.randomUUID()
    const boundary = 'neko_favicons_'+id
    const metadata = {name:'favicons-'+id+'.json',mimeType:'application/json',parents:[folderId],appProperties:{nekoFavicons:'1'}}
    const payload = {format:'neko-tab-favicons',schemaVersion:1,entries}
    const body = ['--'+boundary,'Content-Type: application/json; charset=UTF-8','',JSON.stringify(metadata),
      '--'+boundary,'Content-Type: application/json; charset=UTF-8','',JSON.stringify(payload),'--'+boundary+'--',''].join('\r\n')
    return this.call<DriveFile>(UPLOAD+'/files?uploadType=multipart&fields=id,name,appProperties', {
      method:'POST',headers:{'Content-Type':'multipart/related; boundary='+boundary},body
    })
  }

  /** Immutable upload: never PATCH an existing revision. */
  async writeRevision(folderId: string, revisionId: string, revision: JsonObject): Promise<DriveFile> {
    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(revisionId)) throw new Error('Invalid revision ID')
    const boundary = 'neko_' + crypto.randomUUID()
    const metadata = { name: 'revision-' + revisionId + '.json', mimeType: 'application/json', parents: [folderId], appProperties: { nekoRevision: '1', revisionId, wireSchema: String(revision.schemaVersion === 2 ? 2 : 1) } }
    const body = [
      '--' + boundary,
      'Content-Type: application/json; charset=UTF-8', '', JSON.stringify(metadata),
      '--' + boundary,
      'Content-Type: application/json; charset=UTF-8', '', JSON.stringify(revision),
      '--' + boundary + '--', ''
    ].join('\r\n')
    return this.call<DriveFile>(UPLOAD + '/files?uploadType=multipart&fields=id,name,appProperties', {
      method: 'POST',
      headers: { 'Content-Type': 'multipart/related; boundary=' + boundary },
      body
    })
  }
}
