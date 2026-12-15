import { useEffect,useState } from 'react'
import { SiteIcon } from '../SiteIcon'
import { readIcon } from '../../utils/faviconCache'
import { faviconOrigin } from '../../utils/favicon'
import { conflictTitle,namedOrder,previewValue } from '../../sync/conflictPreview'
import type { Conflict } from '../../sync/merge'
import type { ConflictContext } from '../../sync/engine'

function CachedIcon({url,title}:{url:string;title:string}){
  const origin=faviconOrigin(url)
  const [cached,setCached]=useState<{origin:string;src:string}|null>(null)
  useEffect(()=>{
    let active=true
    if(origin)void readIcon(origin).then(entry=>{if(active&&entry)setCached({origin,src:entry.dataUrl})}).catch(()=>{})
    return ()=>{active=false}
  },[origin])
  return cached&&cached.origin===origin?<img width={16} height={16} alt="" src={cached.src}/>:<SiteIcon url={url} title={title}/>
}
export function ConflictPreview({conflict,context,cloud}:{conflict:Conflict;context:ConflictContext;cloud:boolean}){
  const sides = [['base','Common ancestor'],['local',cloud?'Cloud A':'Local'],['remote',cloud?'Cloud B':'Cloud']] as const
  return <div>
    <strong>{conflictTitle(conflict.path,context)}</strong>
    {sides.map(([side,label])=>{
      const order=namedOrder(conflict,context,side)
      return <div key={side} style={{marginTop:8}}>
        <strong className="saas-hint">{label}</strong>
        {order?<ol style={{margin:'4px 0',paddingLeft:24,maxHeight:200,overflowY:'auto'}}>
          {order.map(item=><li key={item.id} title={item.url || item.label} style={{padding:'3px 4px',overflowWrap:'anywhere',fontWeight:item.changed?600:400,color:item.changed?'var(--text-primary)':undefined,background:item.changed?'rgba(128,128,128,.14)':undefined}}>
            <span style={{display:'inline-flex',alignItems:'center',gap:6}}>{item.url&&<CachedIcon url={item.url} title={item.label}/>}<span>{item.label}</span>{item.changed&&<small>· changed position</small>}</span>
          </li>)}
          {!order.length&&<li>(empty)</li>}
        </ol>:<p className="saas-hint" style={{overflowWrap:'anywhere'}}>{previewValue(conflict,context,side)}</p>}
      </div>
    })}
  </div>
}
