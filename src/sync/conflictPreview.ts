import { isObject } from './merge.ts'
import type { Conflict, JsonObject, Value } from './merge.ts'
import type { ConflictContext } from './engine.ts'

export interface NamedItem { id:string; label:string; url?:string }
function lookup(data:JsonObject,kind:'categories'|'bookmarks',id:string):JsonObject|undefined {
  const quick=data.quickLinks
  if (!isObject(quick) || !isObject(quick[kind])) return undefined
  const items=quick[kind] as JsonObject
  const value=Object.hasOwn(items,id)?items[id]:undefined
  return isObject(value)?value:undefined
}
export function namedItem(context:ConflictContext,side:keyof ConflictContext,kind:'categories'|'bookmarks',id:string):NamedItem {
  const candidates=[context[side],context.local,context.remote,context.base]
  for(const data of candidates) {
    const entity=lookup(data,kind,id)
    const label=kind==='categories'?entity?.name:entity?.title
    if(typeof label==='string') return {id,label:label || '(Untitled)',...(kind==='bookmarks'&&typeof entity?.url==='string'?{url:entity.url}:{})}
  }
  return {id,label:(kind==='categories'?'Unknown category':'Unknown link')+' ('+id.slice(0,8)+')'}
}
export function orderKind(path:string[]):'categories'|'bookmarks'|null{
  if(path[0]!=='quickLinks')return null
  if(path.length===2&&path[1]==='categoryOrder')return 'categories'
  if(path.length===3&&path[1]==='bookmarkOrder')return 'bookmarks'
  return null
}
export function conflictTitle(path:string[],context:ConflictContext):string{
  if(path[0]!=='quickLinks')return path.join(' / ')||'Configuration'
  if(orderKind(path)==='categories')return 'Quick Links / Category order'
  if(orderKind(path)==='bookmarks')return 'Quick Links / '+namedItem(context,'local','categories',path[2]).label+' / Link order'
  if((path[1]==='categories'||path[1]==='bookmarks')&&path[2])return 'Quick Links / '+namedItem(context,'local',path[1],path[2]).label+(path.length>3?' / '+path.slice(3).join(' / '):'')
  return path.join(' / ')
}
export function namedOrder(conflict:Conflict,context:ConflictContext,side:keyof ConflictContext):Array<NamedItem&{changed:boolean}>|null{
  const kind=orderKind(conflict.path)
  const value:Value=conflict[side]
  if(!kind||!Array.isArray(value)||!value.every(id=>typeof id==='string'))return null
  const other=side==='remote'?conflict.local:conflict.remote
  return value.map((id,index)=>({...namedItem(context,side,kind,id),changed:side!=='base'&&(!Array.isArray(other)||other[index]!==id)}))
}
export function previewValue(conflict:Conflict,context:ConflictContext,side:keyof ConflictContext):string {
  const value=conflict[side]
  if(value===undefined)return '(deleted)'
  if(conflict.path[0]==='quickLinks'&&conflict.path[1]==='bookmarks'&&conflict.path[3]==='categoryId'&&typeof value==='string')return namedItem(context,side,'categories',value).label
  if(conflict.path[0]==='quickLinks'&&conflict.path.length===3&&isObject(value)){
    if(conflict.path[1]==='bookmarks')return [value.title, value.url, typeof value.categoryId==='string'?namedItem(context,side,'categories',value.categoryId).label:undefined].filter(v=>typeof v==='string').join(' · ')
    if(conflict.path[1]==='categories'&&typeof value.name==='string')return value.name
  }
  return JSON.stringify(value).slice(0,600)
}
