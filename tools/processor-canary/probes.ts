import {readBounded} from '../../apps/mcp-server/src/processor-http-utils.ts';
/** Offline/operator harness capability. Never imported by any application entrypoint.
 * No successful service response is synthesized here. Caller supplies the reviewed transport/signer.
 */
export type SubjectFault='wrong-subject'|'wrong-environment'|'wrong-audience'|'expired'|'future';
export type TransportFault='sts'|'iam'|'cloud-timeout'|'authority-rejected'|'d1-unavailable';
export function createCanaryProbes(config:{environment?:string;enabled?:boolean;serviceOrigin?:string}={}){
 if(config.environment!=='staging'||config.enabled!==true||!/^https:\/\/[a-z0-9-]+\.a\.run\.app$/.test(config.serviceOrigin??''))throw Error('Canary capability disabled');
 const service=config.serviceOrigin!;
 let captured:Request|undefined;
 return {
  async subjectToken(kind:SubjectFault,claims:{iss:string;sub:string;aud:string},now:number,sign:(payload:Record<string,unknown>)=>Promise<string>){
   const seconds=Math.floor(now/1000);
   const payload:Record<string,unknown>={...claims,env:'staging',iat:seconds,nbf:seconds,exp:seconds+300};
   switch(kind){
    case 'wrong-subject':payload.sub='cf-worker:canary-denied:media-processor';break;
    case 'wrong-environment':payload.env='canary-denied';break;
    case 'wrong-audience':payload.aud='https://canary-denied.invalid';break;
    case 'expired':payload.iat=seconds-600;payload.nbf=seconds-600;payload.exp=seconds-300;break;
    case 'future':payload.iat=seconds+600;payload.nbf=seconds+600;payload.exp=seconds+900;break;
    default:throw Error('Unknown canary probe');
   }
   return sign(payload); // In memory only; never log or serialize tokens in reports.
  },
  transport(kind:TransportFault,real:typeof fetch):typeof fetch{
   const allowed=['sts','iam','cloud-timeout','authority-rejected','d1-unavailable'];
   if(!allowed.includes(kind))throw Error('Unknown canary probe');
   return async(input,init)=>{
    const request=new Request(input,init),url=new URL(request.url);
    if(kind==='sts'&&url.href==='https://sts.googleapis.com/v1/token')return new Response(null,{status:503});
    if(kind==='iam'&&url.origin==='https://iamcredentials.googleapis.com')return new Response(null,{status:503});
    if((kind==='authority-rejected'||kind==='d1-unavailable')&&url.origin==='https://processor-authority.webc-staging.aiwebc.in')return new Response(null,{status:kind==='authority-rejected'?403:503});
    if(kind==='cloud-timeout'&&url.origin===service){
     // Exercise the caller's real deadline. Never contact or stop Cloud Run.
     return new Promise<Response>((_resolve,reject)=>{
      const abort=()=>reject(new DOMException('Canary timeout','AbortError'));
      if(request.signal.aborted)abort();else request.signal.addEventListener('abort',abort,{once:true});
     });
    }
    return real(input,init);
   };
  },
  async capture(request:Request){
   if(captured||request.url!==service+'/v1/jpeg/normalize'||request.method!=='POST')throw Error('Canary replay capture rejected');
   const grant=request.headers.get('x-processing-grant'),auth=request.headers.get('x-processing-auth');
   if(!grant||grant.length>2048||!auth||!/^[a-f0-9]{64}$/.test(auth))throw Error('Canary replay capture rejected');
   const bytes=await readBounded(request.clone(),2_000_000,request.signal);
   if(!bytes.length)throw Error('Canary replay capture rejected');
   captured=new Request(request.url,{method:'POST',headers:request.headers,body:bytes as BodyInit});
  },
  async replay(real:typeof fetch){
   if(!captured)throw Error('Canary capture unavailable');
   const request=captured;captured=undefined;
   // Same signed grant/auth/body, no application request which could mint a new grant.
   const response=await real(request);const status=response.status;await response.body?.cancel();
   return {status,rejected:status!==200};
  },
  dispose(){captured=undefined;},
  async decoderUnavailable():Promise<never>{throw Error('Canary decoder unavailable');},
  async duringDecode(action:()=>Promise<void>){await action();}
 };
}
