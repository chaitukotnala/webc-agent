import {CredentialCipher} from '@aiwebc/security';
import {MetaInstagramAdapter,MetaInstagramPhotoAdapter,type PhotoProvider} from '@aiwebc/integrations';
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
/** D5 has no live wire transport. Its child/parent contract mirrors Meta but all outcomes are synthetic. */
export function localPublishingProvider():PhotoProvider {
  const photo=localPhotoProvider();
  return {mode:'mock',quota:c=>photo.quota(c),createPhoto:(c,i)=>photo.createPhoto(c,i),container:(c,id)=>photo.container(c,id),
    publish:(c,id)=>photo.publish(c,id),verifyMedia:(c,id)=>photo.verifyMedia(c,id),reel:{
      async create(_c,input){if(input.mediaType!=='REELS'||input.shareToFeed!==false||!/^[a-f0-9]{64}$/.test(input.assetHash))return {kind:'rejected',reason:'invalid_request',retryAfter:60000};
        return {kind:'success',value:{containerId:'6666'}};},
      async verify(c,id){return id==='4444'?{kind:'success',value:{mediaId:id,accountId:c.accountId}}:{kind:'unknown',reason:'response'};}
    },carousel:{
      async createChild(_c,input){return {kind:'success',value:{containerId:String(input.ordinal+1)+BigInt('0x'+input.assetHash.slice(0,12)).toString()}};},
      async createParent(_c,input){if(input.children.length<2||input.children.length>10||new Set(input.children).size!==input.children.length)return {kind:'rejected',reason:'invalid_request',retryAfter:60000};
        return {kind:'success',value:{containerId:'5555'}};},
      async verify(c,id){return id==='4444'?{kind:'success',value:{mediaId:id,accountId:c.accountId}}:{kind:'unknown',reason:'response'};}
    }};
}
export async function localStudioSetup(env:LocalStudioEnv,url:URL):Promise<InstagramSetup> {
  if(!localStudioEnabled(env,url))return {status:'disabled'};
  if(!env.LOCAL_STUDIO_KEY||!/^[a-f0-9]{64}$/.test(env.LOCAL_STUDIO_KEY))return {status:'misconfigured'};
  const cipher=await CredentialCipher.create(Uint8Array.from(env.LOCAL_STUDIO_KEY.match(/../g)!,s=>parseInt(s,16)),'local-studio-fixture');
  return {status:'ready',runtime:{origin:url.origin,callbackPath:'/oauth/instagram/callback',redirectUri:'https://synthetic.invalid/oauth/instagram/callback',cipher,
    adapter:new MetaInstagramAdapter({appId:'123456',appSecret:'synthetic-unused',redirectUri:'https://synthetic.invalid/oauth/instagram/callback'},syntheticTransport)}};
}
