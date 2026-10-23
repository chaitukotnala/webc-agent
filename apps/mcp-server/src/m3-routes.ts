import type { D1Database } from '@cloudflare/workers-types';
import { HttpError, type Identity } from '@aiwebc/identity';
import { M3MockStore } from '@aiwebc/data';

/** Only called after existing request authentication/body/origin guards. */
export async function handleM3(request: Request, db: D1Database, identity: Identity,
  org: string, action: string, now: () => number): Promise<Response> {
  const store = new M3MockStore(db,identity,now);
  const json = (value: unknown) => Response.json({mode:'local-simulation',...value as object},
    {headers:{'cache-control':'no-store'}});
  if (request.method==='GET' && action==='jobs') return json({jobs:await store.jobs(org)});
  if (request.method==='GET' && action==='audits') return json({events:await store.audits(org)});
  if (request.method!=='POST') throw new HttpError(405,'Method not allowed');
  let input: unknown;
  try {input=await request.json();} catch {throw new HttpError(400,'Invalid JSON');}
  if (!input || typeof input!=='object' || Array.isArray(input)) throw new HttpError(400,'Invalid request');
  const value = input as Record<string,unknown>;
  const shapes: Record<string,string[]> = {preview:['draftId','dueAt'],approve:['draftId','dueAt','digest'],
    enqueue:['approvalId','key'],dispatch:['jobId'],cancel:['jobId']};
  const shape = shapes[action];
  if (!shape || Object.keys(value).some(key=>!shape.includes(key)) || shape.some(key=>!(key in value)))
    throw new HttpError(400,'Invalid request');
  const string = (key: string) => {
    const field = value[key];
    if (typeof field!=='string' || !field || field.length>200) throw new HttpError(400,'Invalid field');
    return field;
  };
  if (action==='preview' || action==='approve') {
    if (typeof value.dueAt!=='number') throw new HttpError(400,'Invalid schedule');
    return action==='preview' ? json(await store.preview(org,string('draftId'),value.dueAt))
      : json({approval:await store.approve(org,string('draftId'),value.dueAt,string('digest'))});
  }
  if (action==='enqueue') return json({job:await store.enqueue(org,string('approvalId'),string('key'))});
  if (action==='dispatch') return json({job:await store.dispatch(org,string('jobId'))});
  return json({job:await store.cancel(org,string('jobId'))});
}
