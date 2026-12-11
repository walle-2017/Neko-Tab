import { isObject } from './merge.ts'
import type { JsonObject, Value } from './merge.ts'
import { parseRevision } from './revisions.ts'
import type { Revision } from './revisions.ts'

export interface AssetRef { fileId:string; sha256:string }
export async function backgroundHash(value:string):Promise<string> {
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))
  return Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')
}
function validRef(ref:unknown):ref is AssetRef {
  if (!ref || typeof ref!=='object')return false
  const r=ref as AssetRef
  return typeof r.fileId==='string' && /^[a-zA-Z0-9_-]{1,200}$/.test(r.fileId) &&
    typeof r.sha256==='string' && /^[a-f0-9]{64}$/.test(r.sha256)
}
export async function verifyBackgroundAsset(raw:unknown,expected:string):Promise<string> {
  if(!isObject(raw as Value))throw new Error('Invalid background asset')
  const v=raw as JsonObject
  if(v.format!=='neko-tab-background' || v.schemaVersion!==1 || v.sha256!==expected || typeof v.value!=='string' ||
    await backgroundHash(v.value)!==expected)throw new Error('Background asset checksum mismatch')
  return v.value
}
/** Version 2 is opt-in on writing. Readers hydrate to the original logical format
 * so existing revisions, baseline comparisons and conflict rules stay unchanged. */
export async function encodeCloudRevision(revision:Revision,enabled:boolean,store:(value:string,hash:string)=>Promise<string>):Promise<JsonObject> {
  const background=revision.data.background
  if(!enabled || typeof background!=='string' || !background)return {...revision}
  const sha256=await backgroundHash(background)
  const fileId=await store(background,sha256)
  const ref={fileId,sha256}
  if(!validRef(ref))throw new Error('Invalid saved background asset reference')
  const data={...revision.data}
  delete data.background
  return {...revision,schemaVersion:2,data,backgroundAsset:{fileId,sha256}}
}
export async function decodeCloudRevision(raw:unknown,load:(ref:AssetRef)=>Promise<string>):Promise<Revision> {
  if(!isObject(raw as Value))throw new Error('Invalid cloud revision')
  const v=raw as JsonObject
  if(v.schemaVersion!==2)return parseRevision(raw)
  if(!isObject(v.data)||Object.hasOwn(v.data,'background')||!validRef(v.backgroundAsset))
    throw new Error('Invalid background asset reference')
  const ref=v.backgroundAsset
  // Validate the envelope before making another cloud read.
  const logical=parseRevision({...v,schemaVersion:1})
  const value=await load(ref)
  if(await backgroundHash(value)!==ref.sha256)throw new Error('Background asset checksum mismatch')
  return {...logical,data:{...logical.data,background:value}}
}
