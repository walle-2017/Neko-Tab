import type { JsonObject } from '../merge.ts'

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
      const params = new URLSearchParams({ q: query, spaces: 'drive', pageSize: '100', fields: 'nextPageToken,incompleteSearch,files(id,name,appProperties)' })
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

  /** Immutable upload: never PATCH an existing revision. */
  async writeRevision(folderId: string, revisionId: string, revision: JsonObject): Promise<DriveFile> {
    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(revisionId)) throw new Error('Invalid revision ID')
    const boundary = 'neko_' + crypto.randomUUID()
    const metadata = { name: 'revision-' + revisionId + '.json', mimeType: 'application/json', parents: [folderId], appProperties: { nekoRevision: '1', revisionId } }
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
