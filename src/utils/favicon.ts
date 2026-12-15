import { iconHash, readIcon, saveIcon } from './faviconCache.ts'

export function faviconOrigin(url: string): string | null {
  try {
    const target = new URL(url)
    return ['https:','http:'].includes(target.protocol) && !target.username && !target.password ? target.origin : null
  } catch { return null }
}
// Do not probe localhost, IP literals, internal names or custom ports automatically.
export function canFetchIcon(origin: string): boolean {
  try {
    const url = new URL(origin)
    const h = url.hostname.toLowerCase().replace(/\.$/,'')
    return url.protocol === 'https:' && !url.port && h.includes('.') &&
      !/^[0-9.]+$/.test(h) && !h.includes(':') && !/\.(local|localhost|internal|lan|home|test|invalid|onion|corp)$/.test(h)
  } catch { return false }
}
const MAX_IMAGE = 256 * 1024
const MAX_HTML = 512 * 1024
async function readLimited(response: Response, limit: number): Promise<Uint8Array<ArrayBuffer>> {
  if (!response.ok || !response.body || Number(response.headers.get('content-length')) > limit) throw new Error('Unavailable or oversized icon')
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let length = 0
  try {
    for (;;) {
      const {done,value} = await reader.read()
      if (done) break
      length += value.length
      if (length > limit) throw new Error('Response too large')
      chunks.push(value)
    }
  } finally { await reader.cancel().catch(()=>{}); reader.releaseLock() }
  const bytes = new Uint8Array(length)
  let offset = 0
  for (const chunk of chunks) { bytes.set(chunk,offset); offset += chunk.length }
  return bytes
}
async function request(url: string, limit: number): Promise<{bytes:Uint8Array<ArrayBuffer>;type:string}> {
  const response = await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:AbortSignal.timeout(5000)})
  return {bytes:await readLimited(response,limit),type:(response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()}
}
async function png(bytes: Uint8Array<ArrayBuffer>, type: string): Promise<string> {
  const blob = new Blob([bytes],{type})
  const url = URL.createObjectURL(blob)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    if (!img.naturalWidth || !img.naturalHeight || img.naturalWidth > 2048 || img.naturalHeight > 2048) throw new Error('Invalid image dimensions')
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 64
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas unavailable')
    const scale = Math.min(64/img.naturalWidth,64/img.naturalHeight)
    const w = img.naturalWidth*scale, h = img.naturalHeight*scale
    ctx.drawImage(img,(64-w)/2,(64-h)/2,w,h)
    return canvas.toDataURL('image/png')
  } finally { URL.revokeObjectURL(url) }
}
function nativeUrl(origin: string): string {
  return chrome.runtime.getURL('_favicon/')+'?pageUrl='+encodeURIComponent(origin)+'&size=32'
}
let defaultNative: Promise<string | null> | undefined
async function nativeIcon(origin: string): Promise<string | null> {
  try {
    // Compare with the same browser's fallback rather than assuming onError fires.
    defaultNative ??= request(nativeUrl('https://neko-tab-favicon-fallback.invalid'), MAX_IMAGE).then(v=>png(v.bytes,v.type)).catch(()=>null)
    const fallback = await defaultNative
    if (!fallback) return null
    const value = await request(nativeUrl(origin),MAX_IMAGE).then(v=>png(v.bytes,v.type))
    return value === fallback ? null : value
  } catch { return null }
}
export function iconCandidates(html: string, origin: string): string[] {
  const template = document.createElement('template')
  template.innerHTML = html
  const results = new Set<string>()
  for (const link of template.content.querySelectorAll('link[rel][href]')) {
    const rel = (link.getAttribute('rel') || '').toLowerCase().split(/\s+/)
    if (!rel.includes('icon') && !rel.includes('apple-touch-icon')) continue
    try {
      const u = new URL(link.getAttribute('href') || '',origin+'/')
      // Only same-origin, unauthenticated asset requests; avoid third-party disclosure.
      if (u.origin === origin && !u.username && !u.password) {u.hash=''; results.add(u.href)}
    } catch { /* malformed link */ }
    if (results.size >= 3) break
  }
  results.add(origin+'/favicon.ico')
  return [...results]
}
async function websiteIcon(origin: string): Promise<string | null> {
  if (!canFetchIcon(origin)) return null
  let candidates = [origin+'/favicon.ico']
  try {
    const page = await request(origin+'/',MAX_HTML)
    if (page.type === 'text/html') candidates = iconCandidates(new TextDecoder().decode(page.bytes),origin)
  } catch { /* root may require login or redirect */ }
  for (const url of candidates) {
    try {
      const image = await request(url,MAX_IMAGE)
      // Never store executable SVG or arbitrary HTML; rasterize supported formats.
      if (!/^image\/(png|x-icon|vnd\.microsoft\.icon|jpeg|webp|gif|svg\+xml)$/.test(image.type) && !url.endsWith('/favicon.ico')) continue
      return await png(image.bytes,image.type)
    } catch { /* try next candidate */ }
  }
  return null
}
const pending = new Map<string,Promise<string|null>>()
const failed = new Map<string,number>()
const queue: Array<()=>void> = []
let running = 0
function schedule<T>(fn:()=>Promise<T>):Promise<T> {
  return new Promise((resolve,reject)=>{
    const run = () => { running++; void fn().then(resolve,reject).finally(()=>{
      running--; queue.shift()?.()
    }) }
    if (running < 3) run(); else queue.push(run)
  })
}
export async function resolveFavicon(origin: string): Promise<string | null> {
  const cached = await readIcon(origin).catch(()=>undefined)
  if (cached) return cached.dataUrl
  if ((failed.get(origin) || 0) > Date.now()) return null
  const existing = pending.get(origin)
  if (existing) return existing
  const task = schedule(async()=>{
    const cachedAgain = await readIcon(origin).catch(()=>undefined)
    if (cachedAgain) return cachedAgain.dataUrl
    const value = await nativeIcon(origin) || await websiteIcon(origin)
    if (!value) { failed.set(origin,Date.now()+30*60*1000); return null }
    try {
      await saveIcon({origin,dataUrl:value,sha256:await iconHash(value),updatedAt:Date.now()})
    } catch { /* display even if local storage is unavailable */ }
    return value
  }).finally(()=>pending.delete(origin))
  pending.set(origin,task)
  return task
}
export function retryMissingIcons(): void {
  failed.clear()
  window.dispatchEvent(new CustomEvent('neko-favicon-refresh'))
}
