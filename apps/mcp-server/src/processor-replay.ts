import type {D1Database} from '@cloudflare/workers-types';

/** Server-only shared replay gate. Call only AFTER signature/context authorization.
 * Unknown commit outcomes reject. A retry must authenticate a new nonce.
 * All replicas must use the same authoritative database and clock domain.
 */
export class ProcessorReplayStore {
 private db:D1Database; private environment:'local'|'staging'; private now:()=>number;
 constructor(db:D1Database,environment:'local'|'staging',now:()=>number=Date.now){
  if(!['local','staging'].includes(environment))throw new Error('Replay configuration unavailable');
  this.db=db;this.environment=environment;this.now=now;
 }
 async claim(nonce:string,issuedAt:number):Promise<void>{
  const now=Math.floor(this.now()/1000);
  if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(nonce)||
    !Number.isSafeInteger(issuedAt)||issuedAt<now-30||issuedAt>now+5)throw new Error('Replay claim rejected');
  try{
   const result=await this.db.prepare(`INSERT INTO processor_replay_claims(environment,nonce,expires_at)
    VALUES(?,?,?) ON CONFLICT DO NOTHING`).bind(this.environment,nonce,issuedAt+36).run();
   if(result.meta.changes!==1)throw new Error();
  }catch{throw new Error('Replay claim rejected');}
 }
 /** Bounded pruning retains all still-valid requests, including clock skew margin. */
 async prune():Promise<void>{
  await this.db.prepare(`DELETE FROM processor_replay_claims WHERE environment=? AND nonce IN
   (SELECT nonce FROM processor_replay_claims WHERE environment=? AND expires_at<? ORDER BY expires_at LIMIT 100)`)
   .bind(this.environment,this.environment,Math.floor(this.now()/1000)).run();
 }
}
