import type {Fetcher} from '@cloudflare/workers-types';
import {deadline,readBounded} from '../mcp-server/src/processor-http-utils.ts';
export interface GatewayDiagnosticSnapshot {
 readonly event:'processor_gateway_aggregate';readonly schema:1;
 readonly authAccepted:number;readonly authRejected:number;readonly signatureVerified:number;
 readonly signatureRedacted:number;readonly signatureUnverified:number;
 readonly unavailable:number;readonly processingRejected:number;readonly completed:number;
 readonly busy:boolean;readonly stopping:boolean;
}
export interface GatewayDependencies {
 /** Operator log sink only; never a route. Absent/false means no export. */
 diagnosticsEnabled?:boolean;
 diagnosticSink?:(snapshot:Readonly<GatewayDiagnosticSnapshot>)=>void;
 verifyCaller:(header:string|null)=>Promise<void>;
 binding:Pick<Fetcher,'fetch'>;
 enabled:()=>boolean;
 ready:()=>Promise<boolean>;
}
export function createProcessorGateway(environment:string,deps:GatewayDependencies){
 if(environment!=='staging')throw Error('Staging gateway required');
 let busy=false,stopping=false;
 const counters={authAccepted:0,authRejected:0,signatureVerified:0,signatureRedacted:0,signatureUnverified:0,unavailable:0,processingRejected:0,completed:0};
 const exportAggregate=()=>{
  if(deps.diagnosticsEnabled!==true||!deps.diagnosticSink)return;
  // Construct an explicit allowlist. No request, exception, identity, path or user field enters the sink.
  try{deps.diagnosticSink(Object.freeze({event:'processor_gateway_aggregate',schema:1,...counters,busy,stopping}));}catch{/* Logging cannot authorize a request. */}
 };
 return {
  stop(){stopping=true;},
  diagnostics(){return {...counters,busy,stopping};},
  async fetch(request:Request):Promise<Response>{
   const deny=(status:number)=>new Response(null,{status,headers:{'cache-control':'no-store'}});
   try{return await deadline(async signal=>{
    // Never trust platform identity headers or browser credentials as an IAM substitute.
    try{if(request.headers.has('x-serverless-authorization'))throw Error();await deps.verifyCaller(request.headers.get('authorization'));}catch{
     counters.authRejected++;
     // F2 canary evidence only: a platform-redacted signature still fails closed; no claim is trusted.
     if(/^Bearer [^.\s]+\.[^.\s]+\.SIGNATURE_REMOVED_BY_GOOGLE$/.test(request.headers.get('authorization')??''))counters.signatureRedacted++;
     else counters.signatureUnverified++;
     return deny(401);}
    counters.authAccepted++;counters.signatureVerified++;
    if(signal.aborted||stopping||!deps.enabled()||!await deps.ready()){counters.unavailable++;return deny(503);}
    const path=new URL(request.url).pathname;
    if(path==='/readyz'&&request.method==='GET')return deny(204);
    if(path!=='/v1/jpeg/normalize'||request.method!=='POST')return deny(404);
    if(busy)return deny(429);
    if(request.headers.has('origin')||request.headers.has('cookie')||request.headers.get('content-type')!=='image/jpeg')return deny(400);
    const grant=request.headers.get('x-processing-grant')??'',auth=request.headers.get('x-processing-auth')??'';
    if(grant.length>2048||!grant||! /^[a-f0-9]{64}$/.test(auth))return deny(400);
    busy=true;
    try{
     const bytes=await readBounded(request,2000000,signal);if(bytes.length===0||signal.aborted||!deps.enabled())throw Error();
     const response=await deps.binding.fetch('https://media-processor.internal/v1/jpeg/normalize',{
      method:'POST',body:bytes as never,signal:signal as never,
      headers:{'content-type':'image/jpeg','x-processing-grant':grant,'x-processing-auth':auth}});
     const output=await readBounded(response as unknown as Response,2000000,signal);
     if(response.status!==200||signal.aborted||stopping||!deps.enabled())throw Error();
     counters.completed++;
     return new Response(output as BodyInit,{status:200,headers:Object.fromEntries(response.headers)});
    }finally{busy=false;}
   },request.signal);}catch{counters.processingRejected++;return deny(503);}finally{exportAggregate();}
  }
 };
}
