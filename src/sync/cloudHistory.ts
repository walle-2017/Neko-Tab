import { GoogleDrive } from './providers/googleDrive.ts'
import type { DriveFile } from './providers/googleDrive.ts'
import { readRevisionSet } from './revisionCache.ts'
import type { CacheEntry, ReadSet } from './revisionCache.ts'
import { RevisionGraph } from './revisions.ts'

const CACHE_KEY = 'cloud-sync-revision-cache-v1'
export async function readCloudHistory(drive:GoogleDrive, accountId:string, folderId:string, files:DriveFile[]):Promise<ReadSet> {
  const namespace=accountId+':'+folderId
  let cache:CacheEntry[]=[]
  try {
    const stored=(await chrome.storage.local.get(CACHE_KEY))[CACHE_KEY] as {namespace?:string;entries?:CacheEntry[]} | undefined
    if(stored?.namespace===namespace && Array.isArray(stored.entries))cache=stored.entries
  }catch{/* Cache unavailable; read directly from Drive. */}
  const result=await readRevisionSet(files,cache,id=>drive.readRevision(id))
  new RevisionGraph(result.revisions) // Reject incomplete or inconsistent history.
  try { await chrome.storage.local.set({[CACHE_KEY]:{namespace,entries:result.cache}}) }
  catch{/* Cache failure must not prevent sync. */}
  return result
}
