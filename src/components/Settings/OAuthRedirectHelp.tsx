import {useState} from 'react'
import {Copy,ExternalLink} from 'lucide-react'
import {redirectURL} from '../../sync/auth'
import {safeRedirect} from '../../sync/oauthCallback'
export function OAuthRedirectHelp({previous,disabled=false}:{previous?:string;disabled?:boolean}){
  const current=safeRedirect(redirectURL())
  const old=safeRedirect(previous)
  const changed=!!old&&old!==current
  const [feedback,setFeedback]=useState('')
  return <div className="oauth-redirect-help">
    {changed&&<p role="alert">Extension redirect changed. Keep the previous authorized URI and add the current one to the same Google Web OAuth client.</p>}
    {changed&&<p className="saas-hint" style={{overflowWrap:'anywhere'}}>Previous redirect: {old}</p>}
    <label className="saas-label">Current OAuth redirect URI</label>
    <input aria-label="Current OAuth redirect URI" className="saas-input" readOnly value={current||'Identity unavailable'} onFocus={e=>e.currentTarget.select()}/>
    <div className="oauth-redirect-actions">
      <button type="button" className="saas-btn-secondary" disabled={disabled||!current} onClick={()=>void (async()=>{
        try{await navigator.clipboard.writeText(current);setFeedback('Redirect URI copied.')}
        catch{setFeedback('Select the URI above and copy it manually.')}
      })()}><Copy size={14}/> Copy redirect URI</button>
      <a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noreferrer"><ExternalLink size={14}/> Google Cloud credentials</a>
    </div>
    <p className="saas-hint">For a Web OAuth client, add this exact URI (including the trailing slash) to Authorized redirect URIs. Do not remove the old URI or change the client ID.</p>
    {feedback&&<p role="status">{feedback}</p>}
  </div>
}
