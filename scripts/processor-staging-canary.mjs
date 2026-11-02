// Owner-invoked canary only. Default invocation is offline and never reads credentials.
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
export const acceptanceIds=Array.from({length:13},(_,i)=>`AC${i+1}`);
export async function runCanary({origin,org,token,mode},transport=fetch){
 assert.ok(['disabled','candidate'].includes(mode));
 assert.match(origin,/^https:\/\/[a-z0-9.-]+$/);
 assert.ok(!['aiwebc.in','www.aiwebc.in'].includes(new URL(origin).hostname));
 assert.match(org,/^[A-Za-z0-9-]{1,100}$/);assert.ok(token&&token.length<8192);
 const base=origin+'/api/organizations/'+org+'/media';
 const call=async(path,method='GET',body)=>{
  const binary=body instanceof Uint8Array;
  const response=await transport(base+path,{method,redirect:'error',signal:AbortSignal.timeout(15000),
   headers:{authorization:'Bearer '+token,'content-type':binary?'image/jpeg':'application/json'},
   ...(method==='GET'?{}:{body:binary?body:JSON.stringify(body??{})})});
  // Do not print error bodies, tokens, source bytes or headers.
  if(!response.ok)throw Error('Canary request rejected: HTTP '+response.status);
  const reader=response.body.getReader();let size=0,text='';const decoder=new TextDecoder();
  try{for(;;){const p=await reader.read();if(p.done)break;size+=p.value.length;if(size>65536)throw Error('Canary response oversized');text+=decoder.decode(p.value,{stream:true});}}
  finally{await reader.cancel();}return JSON.parse(text);
 };
 const list=await call('');
 if(mode==='disabled'){
  assert.equal(list.processingEnabled,false);
  const denied=await transport(base+'/processing/00000000-0000-0000-0000-000000000000/process',{
   method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:'{}'});
  await denied.body?.cancel();assert.equal(denied.status,503);
  return {mode,processingEnabled:false,processingDenied:true,cloudAcceptance:false};
 }
 assert.equal(list.processingEnabled,true);
 const source=new Uint8Array(await readFile(new URL('../tests/fixtures/jpeg/baseline.jpg',import.meta.url)));
 const {intent}=await call('/intent','POST',{expectedMime:'image/jpeg',maxBytes:source.length});
 const {job}=await call('/processing/upload?intent='+encodeURIComponent(intent.id),'POST',source);
 const path='/processing/'+encodeURIComponent(job.id);
 const result=await call(path+'/process','POST');
 assert.equal(result.assurance,'unaccepted');assert.equal(result.publishEligible,false);assert.equal(result.rawAsset,null);
 assert.ok(result.derivative?.id);assert.equal(result.derivative.publishEligible,false);
 const duplicate=await call(path+'/process','POST');assert.equal(duplicate.derivative.id,result.derivative.id);
 const status=await call(path);assert.equal(status.recovery.quiescenceProven,false);assert.equal(status.rawQuotaHeld,true);
 return {mode,jobId:job.id,derivativeId:result.derivative.id,assurance:result.assurance,publishEligible:false,
  duplicateStable:true,rawQuotaHeld:true,cloudAcceptance:false};
}
export async function main(args){
 if(args.length===0)return {mode:'offline-plan',checks:acceptanceIds.map(id=>({id,status:'NOT_RUN'})),activationReady:false};
 if(args.length!==1||!['--execute-disabled','--execute-candidate'].includes(args[0]))throw Error('Unsupported arguments');
 // This is a real external action only when the owner explicitly executes one of these commands later.
 const origin=process.env.WEBC_CANARY_ORIGIN,org=process.env.WEBC_CANARY_ORG,token=process.env.WEBC_CANARY_SESSION;
 assert.ok(origin&&!/example|invalid|localhost/.test(origin));
 return runCanary({origin,org,token,mode:args[0].slice(10)});
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 try{console.log(JSON.stringify(await main(process.argv.slice(2)),null,2));}
 catch{console.error('Canary did not pass. Inspect sanitized status and durable job state; do not retry blindly.');process.exitCode=1;}
}
