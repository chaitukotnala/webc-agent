import type {Fetcher} from '@cloudflare/workers-types';
export interface ProcessorCloudConfig {
 providerAudience:string;serviceAccount:string;serviceAccountSubject:string;serviceOrigin:string;
}
export type SubjectTokenIssuer=(signal:AbortSignal)=>Promise<string>;
type Transport=(url:string,init:RequestInit)=>Promise<Response>;
const unavailable=()=>new Error('Processor cloud authentication unavailable');
const bearer=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=16384&&/^[A-Za-z0-9._~+\/-]+=*$/.test(v);
async function bounded(response:Response,limit:number,signal:AbortSignal){
 if(!response.body)throw unavailable();
 const reader=response.body.getReader();let size=0;const chunks:Uint8Array[]=[];
 const cancel=()=>{void reader.cancel().catch(()=>{});};signal.addEventListener('abort',cancel,{once:true});
 try{
  for(;;){if(signal.aborted)throw unavailable();const part=await reader.read();if(part.done)break;
   size+=part.value.length;if(size>limit)throw unavailable();chunks.push(part.value);}
  if(signal.aborted)throw unavailable();
  const bytes=new Uint8Array(size);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}return bytes;
 }finally{signal.removeEventListener('abort',cancel);await reader.cancel().catch(()=>{});}
}
/** Inactive, injected WIF transport. No issuer, keys or network fallback are provisioned here.
 * Google IAM validates the external identity; Cloud Run IAM validates the returned ID token.
 */
export class CloudRunProcessorTransport implements Pick<Fetcher,'fetch'> {
 private config:Readonly<ProcessorCloudConfig>;private issuer:SubjectTokenIssuer;
 private transport:Transport;private now:()=>number;
 constructor(config:ProcessorCloudConfig,issuer:SubjectTokenIssuer,transport:Transport,now:()=>number=Date.now){
  if(!/^\/\/iam.googleapis.com\/projects\/[0-9]+\/locations\/global\/workloadIdentityPools\/[a-z0-9-]+\/providers\/[a-z0-9-]+$/.test(config.providerAudience)||
   !/^[a-z0-9-]+@[a-z0-9-]+\.iam\.gserviceaccount\.com$/.test(config.serviceAccount)||
   !/^[0-9]{1,32}$/.test(config.serviceAccountSubject)||
   !/^https:\/\/[a-z0-9-]+\.a\.run\.app$/.test(config.serviceOrigin)||typeof issuer!=='function'||typeof transport!=='function')throw unavailable();
  this.config=Object.freeze({...config});this.issuer=issuer;this.transport=transport;this.now=now;
 }
 fetch:Fetcher['fetch']=async(input,init)=>{
  if(String(input)!=='https://media-processor.internal/v1/jpeg/normalize'||init?.method!=='POST'||
   !(init.body instanceof Uint8Array)||init.body.length===0||init.body.length>2_000_000)throw unavailable();
  const body=init.body.slice(),headers=new Headers(init.headers as HeadersInit);
  if(headers.has('authorization')||headers.has('x-serverless-authorization')||headers.has('cookie'))throw unavailable();
  return this.request(false,body,headers,init.signal as AbortSignal|undefined) as never;
 };
 /** No media, grant or token is exposed. A 503 needs aggregate-log correlation to distinguish disabled admission from platform failure. */
 async probe(signal?:AbortSignal):Promise<{status:number}> {
  const response=await this.request(true,undefined,new Headers(),signal);
  return {status:response.status};
 }
 private async request(probe:boolean,body:Uint8Array|undefined,headers:Headers,parent?:AbortSignal):Promise<Response> {
  const controller=new AbortController();
  const abort=()=>controller.abort();parent?.addEventListener('abort',abort,{once:true});
  if(parent?.aborted)controller.abort();
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{return await Promise.race([(async()=>{
   const signal=controller.signal;
   const json=async(url:string,payload:unknown,token?:string)=>{
    if(signal.aborted)throw unavailable();
    const h:Record<string,string>={'content-type':'application/json'};if(token)h.authorization='Bearer '+token;
    const r=await this.transport(url,{method:'POST',headers:h,body:JSON.stringify(payload),redirect:'manual',signal});
    if(r.status!==200){await r.body?.cancel().catch(()=>{});throw unavailable();}
    return JSON.parse(new TextDecoder().decode(await bounded(r,32768,signal))) as Record<string,unknown>;
   };
   const subject=await this.issuer(signal);if(!bearer(subject)||signal.aborted)throw unavailable();
   const sts=await json('https://sts.googleapis.com/v1/token',{
    audience:this.config.providerAudience,grantType:'urn:ietf:params:oauth:grant-type:token-exchange',
    requestedTokenType:'urn:ietf:params:oauth:token-type:access_token',scope:'https://www.googleapis.com/auth/cloud-platform',
    subjectTokenType:'urn:ietf:params:oauth:token-type:jwt',subjectToken:subject});
   if(!bearer(sts.access_token)||sts.token_type!=='Bearer'||sts.issued_token_type!=='urn:ietf:params:oauth:token-type:access_token'||
    typeof sts.expires_in!=='number'||sts.expires_in<30||sts.expires_in>3600)throw unavailable();
   const result=await json('https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/'+this.config.serviceAccount+':generateIdToken',
    {audience:this.config.serviceOrigin,includeEmail:true},sts.access_token);
   if(!bearer(result.token)||result.token.split('.').length!==3)throw unavailable();
   const segment=result.token.split('.')[1]!;
   const claims=JSON.parse(atob(segment.replaceAll('-','+').replaceAll('_','/'))) as Record<string,unknown>;
   const now=Math.floor(this.now()/1000);
   // Claims are sanity checks of an IAM HTTPS response, not local signature verification.
   if(claims.iss!=='https://accounts.google.com'||claims.aud!==this.config.serviceOrigin||
    claims.sub!==this.config.serviceAccountSubject||claims.email!==this.config.serviceAccount||
    typeof claims.exp!=='number'||typeof claims.iat!=='number'||claims.iat>now+5||claims.iat<now-60||
    claims.exp<=now+5||claims.exp>now+3600||claims.exp<=claims.iat||signal.aborted)throw unavailable();
   headers.set('authorization','Bearer '+result.token);
   const r=await this.transport(this.config.serviceOrigin+(probe?'/readyz':'/v1/jpeg/normalize'),{method:probe?'GET':'POST',...(body?{body:body as BodyInit}:{}),headers,redirect:'manual',signal});
   if(probe){await r.body?.cancel().catch(()=>{});if(![204,401,403,503].includes(r.status))throw unavailable();return new Response(null,{status:r.status});}
   if(r.status!==200){await r.body?.cancel().catch(()=>{});throw unavailable();}
   return new Response(await bounded(r,2_000_000,signal),{status:200,headers:r.headers}) as never;
  })(),new Promise<never>((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(unavailable());},10000);})]);
  }catch{throw unavailable();}finally{clearTimeout(timer);controller.abort();parent?.removeEventListener('abort',abort);}
 };
}
