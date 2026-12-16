import type { JsonObject, Value } from './merge.ts'
import { isObject } from './merge.ts'
import { LIGHT_THEME_IDS, sanitizeFontName } from '../utils/customTheme.ts'

const LEGACY_FONTS = new Set(['JetBrains Mono','Geist Mono','Space Mono','Fira Code','Cascadia Code','IBM Plex Mono','Intel One Mono','Iosevka','Commit Mono','Source Code Pro','Inconsolata','Hack'])
const COLORS = ['bgPrimary','bgSecondary','bgTertiary','textPrimary','textSecondary','accent','accentHover','border','error'] as const
const WEIGHTS = new Set([300,400,500,600,700])
const hex = (value:Value):value is string => typeof value==='string' && /^#[0-9a-fA-F]{6}$/.test(value)
const themeId = (value:Value):value is string => typeof value==='string' && /^custom-[a-zA-Z0-9_-]{1,100}$/.test(value)

export const EXTENDED_APPEARANCE_KEYS = ['customThemes','fontWeight','textColors'] as const
export function hasExtendedAppearance(data:JsonObject):boolean {
  const settings=data.settings
  return isObject(settings) && EXTENDED_APPEARANCE_KEYS.some(key=>Object.hasOwn(settings,key))
}
// Older clients understand only the original theme and font selections.
// Local custom selections remain available even when extended cloud sync is disabled.
export function legacyTheme(settings:JsonObject):Value {
  const id=settings.theme
  if(typeof id !== 'string')return id
  if(LIGHT_THEME_IDS.has(id))return 'paper'
  if(id.startsWith('custom-')){
    const themes=settings.customThemes
    const theme=Array.isArray(themes)?themes.find(t=>isObject(t)&&t.id===id):undefined
    return isObject(theme)&&theme.isLight===true?'paper':'carbon'
  }
  return id
}
export function legacyFont(font:Value):Value {
  return typeof font==='string'&&!LEGACY_FONTS.has(font)?'JetBrains Mono':font
}

export function projectAppearance(input:JsonObject):JsonObject {
  const output:JsonObject={}
  if(input.customThemes!==undefined){
    if(!Array.isArray(input.customThemes)||input.customThemes.length>100)throw new Error('Invalid custom themes')
    const entries:[string,JsonObject][]=[]
    const ids=new Set<string>()
    for(const theme of input.customThemes){
      if(!isObject(theme)||!themeId(theme.id)||ids.has(theme.id)||typeof theme.name!=='string'||!theme.name.trim()||theme.name.length>120||
        typeof theme.isLight!=='boolean'||!isObject(theme.colors))throw new Error('Invalid custom theme')
      ids.add(theme.id)
      const colors:JsonObject={}
      for(const key of COLORS){
        const value=theme.colors[key]
        if(!hex(value))throw new Error('Invalid custom theme color')
        colors[key]=value
      }
      entries.push([theme.id,{name:theme.name,isLight:theme.isLight,colors}])
    }
    output.customThemes=Object.fromEntries(entries)
  }
  if(input.fontWeight!==undefined){
    if(typeof input.fontWeight!=='number'||!WEIGHTS.has(input.fontWeight))throw new Error('Invalid font weight')
    output.fontWeight=input.fontWeight
  }
  if(input.textColors!==undefined){
    if(!isObject(input.textColors))throw new Error('Invalid text colors')
    const {primary,secondary}=input.textColors
    if((primary!==null&&!hex(primary))||(secondary!==null&&!hex(secondary)))throw new Error('Invalid text color')
    output.textColors={primary,secondary}
  }
  if(typeof input.font==='string' && sanitizeFontName(input.font)!==input.font)throw new Error('Invalid font name')
  return output
}
export function restoreAppearance(settings:JsonObject):JsonObject {
  const raw={...settings}
  if(settings.customThemes!==undefined){
    if(!isObject(settings.customThemes))throw new Error('Invalid custom theme map')
    raw.customThemes=Object.entries(settings.customThemes).sort(([a],[b])=>a.localeCompare(b)).map(([id,theme])=>{
      if(!isObject(theme))throw new Error('Invalid custom theme')
      return {...theme,id}
    })
  }
  return raw
}
