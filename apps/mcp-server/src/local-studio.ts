import {CredentialCipher} from '@aiwebc/security';
import {MetaInstagramAdapter,MetaInstagramPhotoAdapter} from '@aiwebc/integrations';
import type {InstagramSetup} from './instagram-config.ts';
export interface LocalStudioEnv {
  APP_ENV?:string;LOCAL_STUDIO_MOCK?:string;LOCAL_STUDIO_KEY?:string;LOCAL_STUDIO_NOW?:string;
  CLERK_ISSUER?:string;INSTAGRAM_OAUTH_ENABLED?:string;
}
export function localStudioEnabled(env:LocalStudioEnv,url:URL) {
  return env.APP_ENV==='local' && env.LOCAL_STUDIO_MOCK==='true' &&
    env.CLERK_ISSUER==='https://synthetic-studio.clerk.accounts.dev' &&
    env.INSTAGRAM_OAUTH_ENABLED!=='true' && ['http://127.0.0.1:8788','http://localhost:8788'].includes(url.origin);
}
/** In-process fixture transport. No fetch/global network fallback exists. */
const syntheticTransport:typeof fetch=async(input,init)=>{
  const u=new URL(typeof input==='string'?input:input instanceof URL?input:input.url);
  if(u.origin!=='https://graph.instagram.com')throw new Error('Synthetic operation unavailable');
  if(u.pathname.endsWith('/content_publishing_limit'))return Response.json({data:[{quota_usage:0,config:{quota_total:10,quota_duration:86400}}]});
  if(u.pathname.endsWith('/media')&&init?.method==='POST')return Response.json({id:'3333'});
  if(u.pathname.endsWith('/media_publish')&&init?.method==='POST')return Response.json({id:'4444'});
  if(u.searchParams.get('fields')==='status_code')return Response.json({status_code:'FINISHED'});
  if(u.searchParams.get('fields')?.includes('media_type'))return Response.json({id:'4444',owner:{id:'2222'},media_type:'IMAGE'});
  if(u.pathname.endsWith('/me'))return Response.json({user_id:'1111',username:'local_synthetic_studio'});
  throw new Error('Synthetic operation unavailable');
};
export const localPhotoProvider=()=>new MetaInstagramPhotoAdapter({kind:'mock',fetch:syntheticTransport});
export async function localStudioSetup(env:LocalStudioEnv,url:URL):Promise<InstagramSetup> {
  if(!localStudioEnabled(env,url))return {status:'disabled'};
  if(!env.LOCAL_STUDIO_KEY||!/^[a-f0-9]{64}$/.test(env.LOCAL_STUDIO_KEY))return {status:'misconfigured'};
  const cipher=await CredentialCipher.create(Uint8Array.from(env.LOCAL_STUDIO_KEY.match(/../g)!,s=>parseInt(s,16)),'local-studio-fixture');
  return {status:'ready',runtime:{origin:url.origin,callbackPath:'/oauth/instagram/callback',redirectUri:'https://synthetic.invalid/oauth/instagram/callback',cipher,
    adapter:new MetaInstagramAdapter({appId:'123456',appSecret:'synthetic-unused',redirectUri:'https://synthetic.invalid/oauth/instagram/callback'},syntheticTransport)}};
}
