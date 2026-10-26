export type InstagramOAuthPurpose = 'basic' | 'publishing';
export interface PendingInstagramOAuth {
  version:1;purpose:InstagramOAuthPurpose;actor:string;organization:string;connectionId:string|null;state:string;createdAt:number;
}
export const INSTAGRAM_PENDING_KEY='webc_instagram_oauth_v1';
const statePattern=/^[A-Za-z0-9_-]{43}$/;
const id=(x:unknown):x is string=>typeof x==='string'&&x.length>0&&x.length<=200;
/** Routing context only. Backend state, purpose, actor and HttpOnly browser cookies remain authoritative. */
export function parsePendingInstagramOAuth(raw:string|null,actor:string,now=Date.now()):PendingInstagramOAuth|null {
  try {
    if(!raw||raw.length>1500)return null;
    const p=JSON.parse(raw) as PendingInstagramOAuth;
    if(p.version!==1||!['basic','publishing'].includes(p.purpose)||p.actor!==actor||!id(p.actor)||!id(p.organization)||
      !statePattern.test(p.state)||!Number.isSafeInteger(p.createdAt)||p.createdAt>now||now-p.createdAt>=600000||
      (p.purpose==='publishing'?!id(p.connectionId):p.connectionId!==null))return null;
    return p;
  }catch{return null;}
}
export function instagramAuthorizationState(value:string,purpose:InstagramOAuthPurpose,appOrigin:string):string {
  const url=new URL(value),redirect=new URL(url.searchParams.get('redirect_uri')??'');
  const scopes=(url.searchParams.get('scope')??'').split(',').sort().join(',');
  if(url.origin!=='https://www.instagram.com'||url.pathname!=='/oauth/authorize'||url.username||url.password||url.hash||
    url.searchParams.getAll('state').length!==1||url.searchParams.get('response_type')!=='code'||
    redirect.origin!==appOrigin||redirect.protocol!=='https:'||redirect.search||redirect.hash||
    scopes!==(purpose==='basic'?'instagram_business_basic':'instagram_business_basic,instagram_business_content_publish')||
    !statePattern.test(url.searchParams.get('state')??''))throw new Error('Instagram authorization is unavailable. Open the configured HTTPS Studio and try again.');
  return url.searchParams.get('state')!;
}
export function instagramCompletionPath(p:PendingInstagramOAuth):string {
  return `/api/organizations/${encodeURIComponent(p.organization)}/instagram/${p.purpose==='publishing'?'publishing/':''}callback`;
}
export interface PublishingCapability {
  connectionId:string;canPublish:boolean;state:string;accountType:string|null;publishingAccountId:string|null;
  expiresAt:number|null;expired:boolean;reasons:readonly string[];
}
export function verifiedPublishingCapability(cap:PublishingCapability|null,id:string,now=Date.now()):boolean {
  return !!cap&&cap.connectionId===id&&cap.canPublish===true&&cap.state==='verified'&&
    ['BUSINESS','CREATOR'].includes(cap.accountType??'')&&/^\d+$/.test(cap.publishingAccountId??'')&&
    Number.isSafeInteger(cap.expiresAt)&&cap.expiresAt!>now&&cap.expired===false&&Array.isArray(cap.reasons)&&cap.reasons.length===0;
}
