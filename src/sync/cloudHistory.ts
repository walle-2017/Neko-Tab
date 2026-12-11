import { GoogleDrive } from './providers/googleDrive.ts'
import type { DriveFile } from './providers/googleDrive.ts'
import { readRevisionSet } from './revisionCache.ts'
import type { CacheEntry, ReadSet } from './revisionCache.ts'
import { decodeCloudRevision, verifyBackgroundAsset } from './backgroundAsset.ts'
import { RevisionGraph } from './revisions.ts'

const CACHE_KEY = 'cloud-sync-revision-cache-v1'
export async function readCloudHistory(drive:GoogleDrive, accountId:string, folderId:string, files:DriveFile[]):Promise<ReadSet> {
  const namespace=accountId+':'+folderId
  let cache:CacheEntry[]=[]
  try {
    const stored=(await chrome.storage.local.get(CACHE_KEY))[CACHE_KEY] as {namespace?:string;entries?:CacheEntry[]} | undefined
    if(stored?.namespace===namespace && Array.isArray(stored.entries))cache=stored.entries
  }catch{/* Cache unavailable; read directly from Drive. */}
  // Asset references are verified against their content hash on every sync.
  // Share the in-flight asset read across revisions in this enumeration.
  const assets=new Map<string,Promise<string>>()
  const metadata=new Map(files.map(f=>[f.id,f]))
  const result=await readRevisionSet(files,cache,async id=>{
    const raw=await drive.readRevision(id)
    const wire=(raw as {schemaVersion?:number}|null)?.schemaVersion
    if ((wire===2)!==(metadata.get(id)?.appProperties?.wireSchema==='2'))
      throw new Error('Revision schema does not match its Drive metadata')
    return decodeCloudRevision(raw,ref=>{
      const key=ref.fileId+':'+ref.sha256
      let result=assets.get(key)
      if(!result){result=drive.readRevision(ref.fileId).then(data=>verifyBackgroundAsset(data,ref.sha256));assets.set(key,result)}
      return result
    })
  })
  new RevisionGraph(result.revisions) // Reject incomplete or inconsistent history.
  try { await chrome.storage.local.set({[CACHE_KEY]:{namespace,entries:result.cache}}) }
  catch{/* Cache failure must not prevent sync. */}
  return result
}
