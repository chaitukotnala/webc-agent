import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import type {Fetcher} from '@cloudflare/workers-types';
import {computeMediaHash,stripJpegMetadata,validateJpeg} from '@aiwebc/security';
import {PrivateJpegProcessingCandidate,JPEG_PROCESSING_POLICY} from '../apps/mcp-server/src/jpeg-processing-candidate.ts';
import {assertPrivateJpegEnvelope} from '../apps/mcp-server/src/jpeg-privacy-envelope.ts';
import {metaFixture} from './helpers/meta-photo-fixtures.ts';
import {verification} from './helpers/verification-fixtures.ts';
import {MediaDeliveryService} from '../apps/mcp-server/src/media-delivery.ts';
import {createWorker} from '../apps/mcp-server/src/index.ts';
import {acceptedMediaProviders} from '../apps/mcp-server/src/media-verification.ts';
import {trustedJpegVerifier} from '../apps/mcp-server/src/trusted-media.ts';

const fixture=async(name:string)=>new Uint8Array(await readFile('tests/fixtures/jpeg/'+name+'.jpg'));
test('H1 genuine baseline/progressive privacy envelope survives metadata stripping',async()=>{
  for(const name of ['baseline','progressive','orientation-6','linear-rgb','progressive-metadata']){
    const bytes=stripJpegMetadata(await fixture(name));assertPrivateJpegEnvelope(bytes);
    assert.equal(validateJpeg(bytes).width,640);assert.equal(validateJpeg(bytes).height,480);
    assert.deepEqual(stripJpegMetadata(bytes),bytes);
    for(const needle of ['Exif','ICC_PROFILE','SYNTHETIC-GPS','SYNTHETIC-ARTIST'])assert.equal(Buffer.from(bytes).includes(Buffer.from(needle)),false);
  }
});
test('processor candidate binds genuine bytes, hashes and fixed endpoint without manufacturing trust',async()=>{
  const source=await fixture('baseline'),output=await fixture('normalized-srgb');let calls=0;
  const binding={async fetch(url:string,init:RequestInit){calls++;assert.equal(url,'https://media-processor.internal/v1/jpeg/normalize');
    assert.equal(init.redirect,'manual');assert.equal(init.method,'POST');assert.deepEqual(new Uint8Array(init.body as ArrayBuffer),source);
    assert.equal(new Headers(init.headers).get('authorization'),null);
    return new Response(output,{headers:{'content-type':'image/jpeg','x-source-sha256':await computeMediaHash(source),
      'x-output-sha256':await computeMediaHash(output),'x-processing-policy':JPEG_PROCESSING_POLICY,'x-processor-version':'poc-1'}});
  }} as unknown as Pick<Fetcher,'fetch'>;
  const result=await new PrivateJpegProcessingCandidate(binding,'poc-1').normalize(source);
  assert.equal(calls,1);assert.equal(result.publishEligible,false);assert.equal(result.assurance,'unaccepted');assert.deepEqual(result.bytes,output);
  const racing=source.slice();const pending=new PrivateJpegProcessingCandidate(binding,'poc-1').normalize(racing);racing.fill(0);
  assert.deepEqual((await pending).bytes,output,'caller mutation cannot change the hashed source snapshot');
  await assert.rejects(new PrivateJpegProcessingCandidate(binding,'poc-1').normalize(new Uint8Array(2_000_001)));
  assert.equal(calls,2,'oversized sources never reach the processing binding');
});
test('processor candidate rejects spoofed evidence, metadata, redirect and oversized response',async()=>{
  const source=await fixture('baseline'),output=await fixture('normalized-srgb');
  for(const fault of ['source','output','version','policy','metadata','redirect','oversized']){
    const body=fault==='metadata'?source:fault==='oversized'?new Uint8Array(2_000_001):output;
    const binding={async fetch(){return new Response(body,{status:fault==='redirect'?302:200,headers:{
      'content-type':'image/jpeg','x-source-sha256':fault==='source'?'0'.repeat(64):await computeMediaHash(source),
      'x-output-sha256':fault==='output'?'0'.repeat(64):await computeMediaHash(body),
      'x-processing-policy':fault==='policy'?'wrong':JPEG_PROCESSING_POLICY,'x-processor-version':fault==='version'?'wrong':'poc-1'}});}} as unknown as Pick<Fetcher,'fetch'>;
    await assert.rejects(new PrivateJpegProcessingCandidate(binding,'poc-1').normalize(source),/JPEG processing unavailable/,fault);
  }
});
test('H3 actual Worker route serves exact genuine JPEG only through explicit local synthetic evidence',async()=>{
  const c=await metaFixture('9999',await fixture('normalized-srgb'));
  try{
    const v=verification(c);assert.equal((await v.run(c.owner,c.org,c.asset.id)).state,'verified');
    const service=new MediaDeliveryService({...c.options,verifier:null,verification:v,publishingEnabled:()=>true});
    await c.claim();const url=await service.issue(c.owner,c.org,c.job.id,c.lease);
    await c.db.prepare("UPDATE photo_executions SET state='creating' WHERE job_id=?").bind(c.job.id).run();
    const env={...c.env,INSTAGRAM_PUBLISHING_ENABLED:'true'},worker=createWorker(null,v);
    // No Clerk token or cookies: the signed capability is the narrow authorization.
    const response=await worker.fetch(new Request(url),env);assert.equal(response.status,200);
    assert.equal(response.headers.get('content-type'),'image/jpeg');assert.match(response.headers.get('cache-control')??'',/no-store/);
    assert.equal(response.headers.get('x-content-type-options'),'nosniff');assert.equal(response.headers.get('referrer-policy'),'no-referrer');
    assert.deepEqual(new Uint8Array(await response.arrayBuffer()),(await c.media.readAssetBytes(c.org,c.asset.id)).bytes);
    const head=await worker.fetch(new Request(url,{method:'HEAD'}),env);assert.equal(head.status,200);assert.equal((await head.arrayBuffer()).byteLength,0);
    for(const disabled of [{INSTAGRAM_PUBLISHING_ENABLED:'false'},{INSTAGRAM_MEDIA_EGRESS_ENABLED:'false'}]){
      const denied=await worker.fetch(new Request(url),{...env,...disabled});assert.notEqual(denied.status,200);assert.equal((await denied.arrayBuffer()).byteLength,0);
    }
    const missing=await createWorker().fetch(new Request(url),env);assert.equal(missing.status,503);
    const forged=await worker.fetch(new Request(url+'tampered'),env);assert.notEqual(forged.status,200);
    assert.equal(trustedJpegVerifier,null);assert.deepEqual(Object.keys(acceptedMediaProviders),[]);
  }finally{await c.mf.dispose();}
});
