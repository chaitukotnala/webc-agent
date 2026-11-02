import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fixture} from './helpers/media-fixtures.ts';
import {computeMediaHash} from '@aiwebc/security';
import {RawMediaProcessing} from '../apps/mcp-server/src/raw-media-processing.ts';
import {sharedProcessorAuthority,RemoteProcessorAuthority} from '../apps/mcp-server/src/processor-shared-authority.ts';
import {signProcessorGrant,type ProcessorGrant} from '../apps/mcp-server/src/processor-authorization.ts';
import {validateGatewayConfig} from '../apps/processor-gateway/config.ts';
test('F9A shared authority denies cross-tenant/invalid source, races replicas, survives client restart and rotation',async()=>{
 const c=await fixture();try{
  const key=await crypto.subtle.generateKey({name:'HMAC',hash:'SHA-256'},false,['sign','verify']),keys=new Map([['old',{key,notAfter:c.clock()+60000}]]);
  const source=new Uint8Array(await readFile('tests/fixtures/jpeg/baseline.jpg'));
  const normalizer={version:'test',async normalize(){throw Error();}};
  const flow=new RawMediaProcessing(c.db,c.owner,c.storage,normalizer,()=>true,c.clock);
  const i=await c.store.createIntent(c.org),job=await flow.upload(c.org,i.id,source,'image/jpeg'),lease=crypto.randomUUID();
  await c.db.prepare("UPDATE media_processing_jobs SET state='processing',lease=?,lease_until=? WHERE id=?").bind(lease,c.clock()+60000,job.id).run();
  const grant:ProcessorGrant={environment:'staging',tenant:await computeMediaHash(new TextEncoder().encode(c.org)),job:job.id,
   lease,nonce:crypto.randomUUID(),issuedAt:c.clock()/1000,sourceHash:await computeMediaHash(source),keyId:'old',policy:'jpeg-srgb-normalize-v1',processorVersion:'test'};
  const endpoints=[sharedProcessorAuthority(c.db,keys,()=>true,c.clock),sharedProcessorAuthority(c.db,keys,()=>true,c.clock)];
  let index=0;
  const transport:typeof fetch=async(input,init)=>endpoints[index++%2]!(new Request(input,init));
  const make=()=>new RemoteProcessorAuthority('https://authority.example.invalid',keys,transport,c.clock);
  const signature=await signProcessorGrant(key,grant);
  await assert.rejects(make().recheck(grant,signature,source));
  const other={...grant,tenant:'b'.repeat(64)};await assert.rejects(make().consume(other,await signProcessorGrant(key,other),source));
  await assert.rejects(make().consume(grant,signature,new Uint8Array([1])));
  const results=await Promise.allSettled([make().consume(grant,signature,source),make().consume(grant,signature,source)]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  await make().recheck(grant,signature,source);
  await assert.rejects(make().consume(grant,signature,source));
  keys.set('new',{key,notAfter:c.clock()+60000});const rotated={...grant,keyId:'new'};
  await assert.rejects(make().consume(rotated,await signProcessorGrant(key,rotated),source));
  keys.delete('old');await assert.rejects(make().recheck(grant,signature,source));
  c.advance(31000);await assert.rejects(make().recheck(rotated,await signProcessorGrant(key,rotated),source));
 }finally{await c.mf.dispose();}
});
test('F9A remote authority refuses forged acknowledgements and redirects',async()=>{
 const key=await crypto.subtle.generateKey({name:'HMAC',hash:'SHA-256'},false,['sign','verify']);
 const keys=new Map([['k',{key,notAfter:Date.now()+60000}]]);
 const grant={keyId:'k'} as ProcessorGrant;
 for(const status of [204,302,500]){
  const remote=new RemoteProcessorAuthority('https://authority.example.invalid',keys,async()=>new Response(null,{status,headers:{'x-authority-proof':'0'.repeat(64)}}));
  await assert.rejects(remote.consume(grant,'0'.repeat(64),new Uint8Array([1])));
 }
});
test('F9A configuration detects unsafe/unknown fields and example cannot start processing',async()=>{
 const template=JSON.parse(await readFile('infra/processor/gateway-config.example.json','utf8'));
 const config=validateGatewayConfig(template);assert.equal(config.enabled,false);assert.equal(config.diagnosticsEnabled,false);
 const {diagnosticsEnabled:_,...oldConfig}=template;assert.equal(validateGatewayConfig(oldConfig).diagnosticsEnabled,false);
 assert.equal(validateGatewayConfig({...template,diagnosticsEnabled:true}).diagnosticsEnabled,true);assert.ok(config.keyNotAfter<Date.now());
 for(const change of [{environment:'production'},{authorityOrigin:'http://localhost'},{audience:'https://wrong.example'},
  {diagnosticsEnabled:'true'},{authorityOrigin:'https://processor-authority.webc-staging.example.invalid'},{authorityOrigin:template.authorityOrigin+'/'},{authorityOrigin:'https://aiwebc.in'},{authorityOrigin:'https://www.aiwebc.in'},{authorityOrigin:'https://a.workers.dev'},{secret:'not-allowed'},{callerSubject:'user'},{enabled:'true'}]){
  assert.throws(()=>validateGatewayConfig({...template,...change}));
 }
});
