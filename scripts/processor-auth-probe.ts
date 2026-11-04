/** Owner-run loopback diagnostic only. Never add this entrypoint to a deployed Worker. */
import type {Fetcher} from '@cloudflare/workers-types';
import {CloudRunProcessorTransport} from '../apps/mcp-server/src/processor-cloud-auth.ts';
import {serviceBindingSubjectIssuer} from '../apps/mcp-server/src/processor-issuer-client.ts';
const origin='https://webc-processor-staging-obxarzjugq-el.a.run.app';
const providerAudience='//iam.googleapis.com/projects/103844758157/locations/global/workloadIdentityPools/webc-staging-pool/providers/cf-worker-issuer';
export interface ProbeEnv {APP_ENV?:string;OWNER_AUTH_PROBE_APPROVED?:string;PROCESSOR_ISSUER?:Pick<Fetcher,'fetch'>}
export async function probe(request:Request,env:ProbeEnv,transport:typeof fetch=fetch):Promise<Response> {
 const url=new URL(request.url);
 if(url.origin!=='http://127.0.0.1:8791'||url.pathname!=='/auth-check'||url.search||request.method!=='POST'||request.body!==null||
  request.headers.has('origin')||request.headers.has('cookie')||request.headers.has('authorization')||request.headers.get('x-webc-owner-probe')!=='non-media' ||
  env.APP_ENV!=='staging'||env.OWNER_AUTH_PROBE_APPROVED!=='true'||!env.PROCESSOR_ISSUER)return new Response(null,{status:403});
 try {
  const issuer=serviceBindingSubjectIssuer(env.PROCESSOR_ISSUER,{issuer:'https://processor-issuer.webc-staging.aiwebc.in',subject:'cf-worker:webc-agent-staging:media-processor',providerAudience});
  const client=new CloudRunProcessorTransport({providerAudience,serviceOrigin:origin,serviceAccount:'webc-processor-invoker@aiwebc-processor-staging.iam.gserviceaccount.com',serviceAccountSubject:'109157399586521244915'},issuer,transport);
  const positive=await client.probe(request.signal);
  const negative=[];
  for(const authorization of [null,'Bearer invalid.synthetic.signature']) {
   const signal=AbortSignal.any([request.signal,AbortSignal.timeout(10000)]);
   const r=await transport(origin+'/readyz',{method:'GET',headers:authorization?{authorization}:{},redirect:'manual',signal});
   await r.body?.cancel();negative.push(r.status);
  }
  // Status alone is not signature/isolation evidence. Require matching aggregate logs at F2.
  return Response.json({schema:1,positiveStatus:positive.status,negativeStatuses:negative,disabledStatusPattern:positive.status===503&&negative.every(s=>s===401||s===403),f2SignatureEvidence:'OWNER_LOG_REVIEW_REQUIRED',mediaSent:false,activationReady:false},{headers:{'cache-control':'no-store'}});
 }catch{return Response.json({error:'Authentication probe unavailable',activationReady:false},{status:503,headers:{'cache-control':'no-store'}});}
}
export default {fetch:(request:Request,env:ProbeEnv)=>probe(request,env)};
