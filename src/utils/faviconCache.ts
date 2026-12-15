export interface FaviconEntry {
  origin: string
  dataUrl: string
  sha256: string
  updatedAt: number
}
const DB = 'neko-tab-favicons-v1'
let database: Promise<IDBDatabase> | undefined
function open(): Promise<IDBDatabase> {
  if (!database) database = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB, 1)
    request.onupgradeneeded = () => request.result.createObjectStore('icons', {keyPath:'origin'})
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  }).catch(error => { database = undefined; throw error })
  return database
}
export async function readIcon(origin: string): Promise<FaviconEntry | undefined> {
  const db = await open()
  return new Promise((resolve,reject) => {
    const request = db.transaction('icons').objectStore('icons').get(origin)
    request.onsuccess = () => resolve(request.result as FaviconEntry | undefined)
    request.onerror = () => reject(request.error)
  })
}
export async function saveIcon(entry: FaviconEntry): Promise<void> {
  const db = await open()
  await new Promise<void>((resolve,reject) => {
    const tx = db.transaction('icons','readwrite')
    const store = tx.objectStore('icons')
    // Atomic insert-if-missing: failed or concurrent lookups never replace a valid icon.
    const request = store.get(entry.origin)
    request.onsuccess = () => { if (!request.result) store.put(entry) }
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error)
  })
  window.dispatchEvent(new CustomEvent('neko-favicon-cache', {detail:entry.origin}))
}
/** One transaction, insert only; existing valid cache records are not overwritten. */
export async function insertMissingIcons(entries: FaviconEntry[]): Promise<number> {
  if (!entries.length) return 0
  const db = await open()
  let inserted = 0
  await new Promise<void>((resolve,reject) => {
    const tx = db.transaction('icons','readwrite')
    const store = tx.objectStore('icons')
    for (const entry of entries) {
      const request = store.get(entry.origin)
      request.onsuccess = () => {
        if (!request.result) { store.put(entry); inserted++ }
      }
    }
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error)
  })
  for (const entry of entries) window.dispatchEvent(new CustomEvent('neko-favicon-cache',{detail:entry.origin}))
  return inserted
}
export async function iconHash(dataUrl: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(dataUrl))
  return Array.from(new Uint8Array(digest), b=>b.toString(16).padStart(2,'0')).join('')
}
