import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {R2MediaStorageAdapter,MediaStore} from '@aiwebc/data';
import {fixture} from './helpers/media-fixtures.ts';
import {RawMediaProcessing} from '../apps/mcp-server/src/raw-media-processing.ts';

test('F9F actual R2 write arriving after adapter timeout and cancellation cannot release quota or complete across restart/tenant',async()=>{
 const c=await fixture();let release!:()=>void;
 const gate=new Promise<void>(resolve=>{release=resolve;});let late:Promise<unknown>|undefined;
 try{
  const bucket=new Proxy(c.bucket,{get(target,prop){
   if(prop==='put')return (...args:Parameters<typeof target.put>)=>{late=gate.then(()=>target.put(...args));return late;};
   const value=Reflect.get(target,prop,target);return typeof value==='function'?value.bind(target):value;
  }});
  const storage=new R2MediaStorageAdapter(bucket,1000),normalizer={version:'f9f-race',async normalize():Promise<never>{throw Error('Must not decode');}};
  const flow=new RawMediaProcessing(c.db,c.owner,storage,normalizer,()=>true,c.clock);
  const media=new MediaStore(c.db,c.owner,storage,c.clock),intent=await media.createIntent(c.org);
  const bytes=new Uint8Array(await readFile('tests/fixtures/jpeg/baseline.jpg'));
  await assert.rejects(flow.upload(c.org,intent.id,bytes,'image/jpeg'));
  const row=await c.db.prepare('SELECT id,source_key FROM media_processing_jobs WHERE organization_id=? AND raw_intent=?').bind(c.org,intent.id).first<{id:string;source_key:string}>();assert.ok(row);assert.ok(late);
  assert.equal(await storage.stat(row.source_key),null);
  await flow.cancel(c.org,row.id);c.advance(901000);release();await late;
  assert.ok(await storage.stat(row.source_key),'Real local R2 put completed after timeout/cancel');
  const restart=new RawMediaProcessing(c.db,c.owner,new R2MediaStorageAdapter(c.bucket),normalizer,()=>true,c.clock);
  await assert.rejects(restart.process(c.org,row.id));await assert.rejects(restart.releaseDiscardedQuota(c.org,row.id));
  const state=await restart.reconcileRaw(c.org,row.id);assert.equal(state.state,'failed');assert.equal(state.rawQuotaHeld,true);
  assert.equal(state.recovery.quiescenceProven,false);assert.equal(state.recovery.quotaReleaseBlocked,true);assert.equal(state.publishEligible,false);
  const other=new RawMediaProcessing(c.db,c.other,storage,normalizer,()=>true,c.clock);
  await assert.rejects(other.diagnostics(c.org,row.id));await assert.rejects(other.diagnostics(c.org2,row.id));
  assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM media_processing_evidence').first('n'),0);
  assert.ok(await storage.stat(row.source_key),'No automatic deletion of raw bytes');
 }finally{release();await late?.catch(()=>{});await c.mf.dispose();}
});
