import { parseRevision } from './revisions.ts'
import type { Revision } from './revisions.ts'
import type { DriveFile } from './providers/googleDrive.ts'

export interface CacheEntry { id:string; stamp:string; revision:Revision }
export interface ReadSet { revisions:Revision[]; downloaded:number; cache:CacheEntry[] }
const stamp = (file:DriveFile) => file.appProperties?.wireSchema !== '2' && file.version && file.md5Checksum ? file.version+':'+file.md5Checksum : ''
const maxBytes = 768 * 1024
function checked(file:DriveFile,value:unknown):Revision {
  const revision=parseRevision(value)
  if (file.appProperties?.revisionId && file.appProperties.revisionId!==revision.revisionId) throw new Error('Drive revision ID does not match metadata')
  return revision
}
/** Always enumerate Drive files. Cache bodies only when ID and server version/checksum match.
 * Deleted, replaced and unlisted files must never be resurrected from cache. */
export async function readRevisionSet(files:DriveFile[], old:CacheEntry[], fetchRevision:(id:string)=>Promise<unknown>):Promise<ReadSet> {
  const cached=new Map(old.map(entry=>[entry.id,entry]))
  const revisions:Revision[]=[]
  const entries:CacheEntry[]=[]
  let downloaded=0
  for(let i=0;i<files.length;i+=4) {
    const batch=await Promise.all(files.slice(i,i+4).map(async file=>{
      const key=stamp(file)
      const previous=cached.get(file.id)
      if(key && previous?.stamp===key) {
        try{return {file,revision:checked(file,previous.revision),stamp:key}}
        catch{/* Invalid cache must be refetched. */}
      }
      downloaded++
      return {file,revision:checked(file,await fetchRevision(file.id)),stamp:key}
    }))
    for(const item of batch) {
      revisions.push(item.revision)
      if(item.stamp)entries.push({id:item.file.id,stamp:item.stamp,revision:item.revision})
    }
  }
  // Local cache eviction is not cloud history deletion.
  const cache:CacheEntry[]=[]
  let size=0
  for(const entry of entries.reverse()) {
    const bytes=new TextEncoder().encode(JSON.stringify(entry)).length
    if(size+bytes>maxBytes)continue
    cache.push(entry);size+=bytes
  }
  return {revisions,downloaded,cache}
}
