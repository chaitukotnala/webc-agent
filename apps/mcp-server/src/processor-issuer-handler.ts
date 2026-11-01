import {ISSUER_INTERNAL_URL,ISSUER_TOKEN_LIFETIME_SECONDS,processorIssuerFromEnv,type IssuerEnv} from './processor-issuer.ts';
const PURPOSE='processor-subject-v1';
const WINDOW_MS=60_000,MAX_PER_WINDOW=30;
const deny=(status:number)=>new Response(null,{status,headers:{'cache-control':'no-store'}});
/** Per-isolate bound only; Google audit logs remain the authoritative exchange record. */
export function issuerRateLimiter(now:()=>number=Date.now){
 let start=0,count=0;
 return ()=>{const t=now();if(t-start>=WINDOW_MS||t<start){start=t;count=0;}return ++count<=MAX_PER_WINDOW;};
}
/** Service-binding-only request shape. Public, browser or proxied requests are refused even if a route is misconfigured. */
export function isInternalIssuerRequest(request:Request){
 if(request.url!==ISSUER_INTERNAL_URL||request.method!=='POST'||request.body!==null)return false;
 for(const name of ['origin','cookie','authorization','cf-connecting-ip','x-forwarded-for','x-real-ip','true-client-ip','cf-ray'])
  if(request.headers.has(name))return false;
 return request.headers.get('x-webc-issuer-purpose')===PURPOSE;
}
export function createIssuerHandler(now:()=>number=Date.now){
 const allow=issuerRateLimiter(now);
 return async(request:Request,env:IssuerEnv):Promise<Response>=>{
  if(!isInternalIssuerRequest(request))return deny(404);
  let issuer;try{issuer=await processorIssuerFromEnv(env,now);}catch{return deny(503);}
  if(!allow())return deny(429);
  try{
   const token=await issuer.sign();
   return new Response(JSON.stringify({subject_token:token,expires_in:ISSUER_TOKEN_LIFETIME_SECONDS}),
    {status:200,headers:{'content-type':'application/json','cache-control':'no-store'}});
  }catch{return deny(503);}
 };
}
export const ISSUER_REQUEST_PURPOSE=PURPOSE;
