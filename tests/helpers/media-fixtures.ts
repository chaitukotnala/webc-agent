import { readFile, readdir } from 'node:fs/promises';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import type { D1Database, R2Bucket } from '@cloudflare/workers-types';
import { Store, MediaStore, MemoryMediaStorageAdapter, type ObjectIdentity, type CreateOutcome } from '@aiwebc/data';

/** Structural fixture only. Intentionally does not claim full JPEG decoding/sRGB acceptance. */
export function structuralJpeg(seed = 0): Uint8Array {
  return new Uint8Array([0xff,0xd8, 0xff,0xc0,0,17,8, 4,56,4,56,3,
    1,0x11,0,2,0x11,1,3,0x11,1, 0xff,0xda,0,8,1,1,0,0,0x3f,0, seed,1,2,3,0xff,0xd9]);
}
export async function migrate(db: D1Database, through = '9999') {
  for (const file of (await readdir('migrations')).filter(f=>f.endsWith('.sql') && f.slice(0,4)<=through).sort()) {
    const source = (await readFile('migrations/'+file,'utf8')).replace(/^--.*$/gm,'');
    for (const sql of source.match(/\s*CREATE TRIGGER[\s\S]*?\nEND;|(?!\s*CREATE TRIGGER)[^;]+;/g) ?? [])
      await db.prepare(sql).run();
  }
}
export class FaultStorage extends MemoryMediaStorageAdapter {
  mode: 'normal' | 'before' | 'lost' | 'delayed' = 'normal';
  writeCalls = 0;
  deleteFails = false;
  saved: { object: ObjectIdentity; bytes: Uint8Array } | undefined;
  onWrite: (() => Promise<void>) | undefined;
  onRead: (() => Promise<void>) | undefined;
  override async createOnce(object: ObjectIdentity, bytes: Uint8Array): Promise<CreateOutcome> {
    this.writeCalls++;
    if (this.mode === 'before') throw new Error('synthetic prewrite interruption');
    if (this.mode === 'delayed') { this.saved = { object, bytes: bytes.slice() }; return { kind:'unknown' }; }
    const result = await super.createOnce(object,bytes);
    await this.onWrite?.();
    if (this.mode === 'lost') return { kind:'unknown' };
    return result;
  }
  override async readVerified(object: ObjectIdentity) {
    const result = await super.readVerified(object);
    await this.onRead?.();
    return result;
  }
  override async remove(key: string) {
    if (this.deleteFails) throw new Error('synthetic deletion failure');
    await super.remove(key);
  }
  async deliverLate() {
    if (this.saved) await super.createOnce(this.saved.object,this.saved.bytes);
  }
}
export async function fixture(through = '9999') {
  const mf = new Miniflare(convertV4MiniflareOptions({ modules:true, script:'export default {}',
    d1Databases:{DB:'h026-'+crypto.randomUUID()}, r2Buckets:{MEDIA_BUCKET:'local-only-'+crypto.randomUUID()} }));
  try {
    const db = await mf.getD1Database('DB') as unknown as D1Database;
    const bucket = await mf.getR2Bucket('MEDIA_BUCKET') as unknown as R2Bucket;
    await migrate(db,through);
    const owner = { subject:'user_h026_owner', tokenId:'synthetic_owner' };
    const admin = { subject:'user_h026_admin', tokenId:'synthetic_admin' };
    const other = { subject:'user_h026_other', tokenId:'synthetic_other' };
    const base = new Store(db,owner);
    await base.registerSelf();
    const org = (await base.createOrganization('H026 local')).id;
    await new Store(db,admin).registerSelf(); await base.setMember(org,admin.subject,'admin');
    const otherBase = new Store(db,other); await otherBase.registerSelf();
    const org2 = (await otherBase.createOrganization('H026 second tenant')).id;
    const storage = new FaultStorage(); let now = 1_000_000;
    const clock = () => now;
    const store = new MediaStore(db,owner,storage,clock);
    return { mf,db,bucket,owner,admin,other,org,org2,base,storage,store,clock,
      advance:(ms:number)=>{now+=ms;}, restart:()=>new MediaStore(db,owner,storage,clock) };
  } catch(error) { await mf.dispose(); throw error; }
}
export function faultDatabase(db: D1Database) {
  const fault = { failBatch: 0, commitThenThrow: false, batches: 0 };
  const proxy = new Proxy(db, { get(target,prop) {
    if (prop === 'batch') return async (statements: Parameters<D1Database['batch']>[0]) => {
      fault.batches++;
      if (fault.failBatch === fault.batches) {
        if (fault.commitThenThrow) await target.batch(statements);
        throw new Error('synthetic D1 failure');
      }
      return target.batch(statements);
    };
    const value = Reflect.get(target,prop,target);
    return typeof value === 'function' ? value.bind(target) : value;
  } });
  return { db:proxy,fault };
}
