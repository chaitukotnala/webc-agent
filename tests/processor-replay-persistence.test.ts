import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import type {D1Database} from '@cloudflare/workers-types';
import {ProcessorReplayStore} from '../apps/mcp-server/src/processor-replay.ts';
import {fixture} from './helpers/media-fixtures.ts';
test('F7 replay survives real Miniflare shutdown and restart with persisted D1',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'webc-f7-replay-'));
 const start=()=>new Miniflare(convertV4MiniflareOptions({modules:true,script:'export default {}',d1Databases:{DB:'f7-replay'},resourcePersistencePath:directory}));
 let mf=start();const nonce=crypto.randomUUID(),clock=()=>1000000;
 try{
  let db=await mf.getD1Database('DB') as unknown as D1Database;
  await db.prepare("CREATE TABLE processor_replay_claims(environment TEXT,nonce TEXT,expires_at INTEGER,PRIMARY KEY(environment,nonce))").run();
  await new ProcessorReplayStore(db,'local',clock).claim(nonce,1000);
  await mf.dispose();mf=start();db=await mf.getD1Database('DB') as unknown as D1Database;
  await assert.rejects(new ProcessorReplayStore(db,'local',clock).claim(nonce,1000));
  await new ProcessorReplayStore(db,'local',clock).claim(crypto.randomUUID(),1000);
  assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM processor_replay_claims').first('n'),2);
 }finally{await mf.dispose();}
 // Temporary synthetic database retained for inspection; no credentials or customer data.
});
test('F7 additive migration preserves every populated application table from 0023',async()=>{
 const c=await fixture('0023');try{
  const intent=await c.store.createIntent(c.org);
  await c.store.finalizeUpload(c.org,intent.id,'synthetic.jpg',new Uint8Array(await readFile('tests/fixtures/jpeg/baseline.jpg')));
  const tables=(await c.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name").all<{name:string}>()).results;
  const snapshot=()=>Promise.all(tables.map(async({name})=>(await c.db.prepare('SELECT * FROM "'+name.replaceAll('"','""')+'" ORDER BY rowid').all()).results));
  const before=await snapshot(),sql=(await readFile('migrations/0024_processor_replay.sql','utf8')).replace(/^--.*$/gm,'');
  for(const statement of sql.match(/\s*CREATE TRIGGER[\s\S]*?\nEND;|(?!\s*CREATE TRIGGER)[^;]+;/g)??[])await c.db.prepare(statement).run();
  assert.deepEqual(await snapshot(),before);assert.equal((await c.db.prepare('PRAGMA foreign_key_check').all()).results.length,0);
 }finally{await c.mf.dispose();}
});
