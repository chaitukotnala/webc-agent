import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {D1Database} from '@cloudflare/workers-types';
import {fixture} from './helpers/media-fixtures.ts';
import {ProcessorReplayStore} from '../apps/mcp-server/src/processor-replay.ts';

test('F7 shared replay: independent instances, concurrent duplicates, restart and expiry',async()=>{
 const c=await fixture();try{
  const a=new ProcessorReplayStore(c.db,'local',c.clock),b=new ProcessorReplayStore(c.db,'local',c.clock);
  const nonce=crypto.randomUUID(),stamp=Math.floor(c.clock()/1000);
  const results=await Promise.allSettled([a.claim(nonce,stamp),b.claim(nonce,stamp)]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  await assert.rejects(new ProcessorReplayStore(c.db,'local',c.clock).claim(nonce,stamp));
  await a.prune();await assert.rejects(b.claim(nonce,stamp));
  c.advance(37_000);await a.prune();await assert.rejects(b.claim(nonce,stamp));
  assert.equal(await c.db.prepare('SELECT COUNT(*) AS n FROM processor_replay_claims').first('n'),0);
  await b.claim(crypto.randomUUID(),Math.floor(c.clock()/1000));
  assert.equal((await c.db.prepare('PRAGMA foreign_key_check').all()).results.length,0);
 }finally{await c.mf.dispose();}
});
test('F7 replay store fails closed for unavailable or ambiguously committed state',async()=>{
 const c=await fixture();try{
  const nonce=crypto.randomUUID(),stamp=Math.floor(c.clock()/1000);
  const broken={prepare(){throw new Error('offline');}} as unknown as D1Database;
  await assert.rejects(new ProcessorReplayStore(broken,'local',c.clock).claim(nonce,stamp));
  const real=new ProcessorReplayStore(c.db,'local',c.clock);await real.claim(nonce,stamp);
  // Lost acknowledgement must not be recovered as permission to execute again.
  await assert.rejects(new ProcessorReplayStore(c.db,'local',c.clock).claim(nonce,stamp));
  await assert.rejects(real.claim(crypto.randomUUID(),stamp+6));
  await assert.rejects(real.claim(crypto.randomUUID(),stamp-31));
  await assert.rejects(real.claim('invalid',stamp));
 }finally{await c.mf.dispose();}
});
