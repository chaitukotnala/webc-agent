import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {verifiedPublishingCapability,type PublishingCapability,type InstagramOAuthPurpose} from './instagram-oauth.ts';

export function InstagramConsentDialog({purpose,account,onConfirm,onClose}:{purpose:InstagramOAuthPurpose;account:string;
  onConfirm:()=>Promise<void>;onClose:()=>void}) {
  const dialog=useRef<HTMLDialogElement>(null),mounted=useRef(false);
  const [consent,setConsent]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  useLayoutEffect(()=>{mounted.current=true;const focus=document.activeElement;dialog.current?.showModal();
    return()=>{mounted.current=false;dialog.current?.close();if(focus instanceof HTMLElement)focus.focus();};},[]);
  const publishing=purpose==='publishing';
  return <dialog ref={dialog} className="editor-dialog" aria-labelledby="instagram-consent-title" onCancel={event=>{event.preventDefault();if(!busy)onClose();}}>
    <form onSubmit={event=>{event.preventDefault();if(!consent||busy)return;setBusy(true);setError('');
      void onConfirm().catch(()=>{if(mounted.current)setError('Authorization could not start. Check your workspace access and configured HTTPS Studio address, then try again.');})
        .finally(()=>{if(mounted.current)setBusy(false);});}}>
      <p className="eyebrow">INSTAGRAM PERMISSION</p>
      <h2 id="instagram-consent-title">{publishing?'Authorize Instagram publishing':'Connect Instagram profile'}</h2>
      <p>{publishing?`Upgrade ${account} using the same Instagram Professional account. Business and Creator accounts are supported. Your basic connection is preserved if verification fails.`:'Connect your Instagram Professional account to read its profile ID and username.'}</p>
      <p>{publishing?'Requested permissions: instagram_business_basic and instagram_business_content_publish. Both must be positively verified after you return.':'Requested permission: instagram_business_basic. This does not authorize publishing.'}</p>
      <p>Real publishing remains disabled. Granting permission does not approve or publish a post; every future post needs a separate exact-content approval.</p>
      <label className="oauth-consent"><input type="checkbox" checked={consent} disabled={busy} onChange={e=>setConsent(e.target.checked)}/>
        {publishing?'I authorize requesting publishing permissions for this account.':'I consent to connecting this account for basic profile access.'}</label>
      {error&&<p role="alert">{error}</p>}
      <div className="dialog-actions"><button type="button" className="outline-button" disabled={busy} onClick={onClose}>Cancel</button>
        <button className="primary-button" disabled={!consent||busy}>{busy?'Starting authorization…':'Continue to Instagram'}</button></div>
    </form>
  </dialog>;
}

export function InstagramPublishingPermission({org,connectionId,isOwner,oauthEnabled,synthetic,basicExpired,api,onUpgrade,onStatusChanged}:
  {org:string;connectionId:string;isOwner:boolean;oauthEnabled:boolean;synthetic:boolean;basicExpired:boolean;
    api:<T>(path:string,init?:RequestInit)=>Promise<T>;onUpgrade:()=>void;onStatusChanged:()=>void}) {
  const [cap,setCap]=useState<PublishingCapability|null>(null),[busy,setBusy]=useState(true),[failed,setFailed]=useState(false),[tick,setTick]=useState(0);
  const callback=useRef(onStatusChanged);callback.current=onStatusChanged;
  useEffect(()=>{
    let active=true;let sequence=0;
    const refresh=async()=>{const request=++sequence;setBusy(true);setCap(null);setFailed(false);
      try {const result=await api<{capability:PublishingCapability}>(`/api/organizations/${encodeURIComponent(org)}/instagram/publishing/capability?connectionId=${encodeURIComponent(connectionId)}`);
        if(active&&request===sequence)setCap(result.capability);
      }catch{if(active&&request===sequence)setFailed(true);}
      finally{if(active&&request===sequence){setBusy(false);callback.current();}}
    };
    void refresh();const focus=()=>{if(document.visibilityState==='visible')void refresh();};
    window.addEventListener('focus',focus);document.addEventListener('visibilitychange',focus);
    return()=>{active=false;window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',focus);};
  },[org,connectionId,api,tick]);
  useEffect(()=>{
    if(!cap?.expiresAt||cap.expiresAt<=Date.now())return;
    const timer=setTimeout(()=>setTick(x=>x+1),Math.min(cap.expiresAt-Date.now()+1,2147483647));return()=>clearTimeout(timer);
  },[cap]);
  const verified=!basicExpired&&verifiedPublishingCapability(cap,connectionId);
  const reasons=Array.isArray(cap?.reasons)?cap.reasons.filter((x):x is string=>typeof x==='string'):[];
  return <section className="instagram-permission" aria-label="Instagram publishing permission">
    <p><strong>Basic access:</strong> {basicExpired?'Expired — reconnect before upgrading.':failed?'Last known profile connection; current access is unverified.':'Connected for profile reads.'}</p>
    <p role="status"><strong>Publishing permission:</strong> {busy?'Checking…':failed?'Could not verify':verified?'Verified':cap?.state==='revoked'?'Revoked':cap?.expired?'Expired':cap?.state==='identity_unverified'?'Identity unverified':'Not verified'}</p>
    {verified?<p>{cap!.accountType==='CREATOR'?'Creator':'Business'} account · Publishing identity {cap!.publishingAccountId}. Both required permissions verified. Authorization expires {new Date(cap!.expiresAt!).toLocaleString()}.</p>:
      <p>{failed?'Permission status is unavailable. Check again before reviewing a post.':reasons.join(' ')||'Basic profile access does not authorize publishing.'}</p>}
    <p>Real publishing and external media delivery remain disabled.{synthetic?' This is a synthetic local connection; live OAuth is unavailable.':''}</p>
    <div className="connection-actions">
      <button className="outline-button" disabled={busy} onClick={()=>setTick(x=>x+1)}>Check publishing permission</button>
      {isOwner&&<button className="primary-button" disabled={!oauthEnabled||synthetic||basicExpired||busy} onClick={onUpgrade}>
        {verified?'Reauthorize publishing':'Upgrade to publishing'}</button>}
    </div>
    {!isOwner&&<p>A workspace owner must authorize publishing permissions.</p>}
    <p>To revoke access in Instagram, remove this app in Instagram’s app permissions, then check the connection again. Disconnecting here removes WebC’s stored connection; it does not revoke Meta’s app permission.</p>
  </section>;
}
