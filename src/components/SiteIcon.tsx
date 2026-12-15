import { useEffect, useState } from 'react'
import { faviconOrigin, resolveFavicon } from '../utils/favicon'

interface SiteIconProps {
  url: string
  title: string
  size?: number
  quickLink?: boolean
}

export function SiteIcon({ url, title, size = 16, quickLink = false }: SiteIconProps) {
  const origin = faviconOrigin(url)
  const [icon,setIcon] = useState<{origin:string;src:string}|null>(null)
  const [failed,setFailed] = useState<string|null>(null)
  useEffect(()=>{
    if (!origin || !quickLink) return
    let cancelled = false
    const load = () => { void resolveFavicon(origin).then(src=>{
      if (!cancelled && src) {setIcon({origin,src});setFailed(null)}
    }).catch(()=>{}) }
    const changed = (event: Event) => { if ((event as CustomEvent).detail === origin) load() }
    load()
    window.addEventListener('neko-favicon-cache',changed)
    window.addEventListener('neko-favicon-refresh',load)
    return ()=>{cancelled=true;window.removeEventListener('neko-favicon-cache',changed);window.removeEventListener('neko-favicon-refresh',load)}
  },[origin,quickLink])
  let src: string | null = null
  if (origin && quickLink && icon?.origin === origin) src = icon.src
  else if (origin && !quickLink) {
    try { src = chrome.runtime.getURL('_favicon/')+'?pageUrl='+encodeURIComponent(origin)+'&size=32' } catch { /* unavailable */ }
  }
  if (!src || failed === src) {
    return <span className="site-icon-letter" style={{width:size,height:size,fontSize:size*0.6}} aria-hidden="true">{(title.trim()[0] || '?').toUpperCase()}</span>
  }
  return <img className="site-icon-img" src={src} width={size} height={size} alt="" loading="lazy" onError={()=>setFailed(src)}/>
}
