import { useState } from 'react';

interface Draft { id:string;title:string;version:number }
interface Preview {digest:string;manifest:{draftId:string;version:number;caption:string;dueAt:number;media:string;account:string}}
interface Job {id:string;state:string}
type Api = <T>(path:string,init?:RequestInit)=>Promise<T>;

/** Local simulation; never selects a real Instagram connection or uploads a user image. */
export function M3Simulation({org,drafts,api}:{org:string;drafts:Draft[];api:Api}) {
  const [draftId,setDraftId]=useState('');
  const [schedule,setSchedule]=useState('');
  const [preview,setPreview]=useState<Preview|null>(null);
  const [jobs,setJobs]=useState<Job[]>([]);
  const [events,setEvents]=useState<{action:string;resource_id:string;created_at:number}[]>([]);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState('');
  const [approval,setApproval]=useState<{id:string;key:string}|null>(null);
  const prefix=`/api/organizations/${encodeURIComponent(org)}/m3/`;
  const current=drafts.find(d=>d.id===preview?.manifest.draftId);
  const stale=!!preview && (!current || current.version!==preview.manifest.version);
  const post=<T,>(action:string,body:unknown)=>api<T>(prefix+action,{method:'POST',body:JSON.stringify(body)});
  const refresh=async()=>{
    setJobs((await api<{jobs:Job[]}>(prefix+'jobs')).jobs);
    setEvents((await api<{events:typeof events}>(prefix+'audits')).events);
  };
  const run=async(fn:()=>Promise<void>)=>{
    setBusy(true);setNotice('');
    try {await fn();} catch(e) {setNotice(e instanceof Error?e.message:'Simulation failed');}
    finally {setBusy(false);}
  };
  const reset=()=>{setPreview(null);setApproval(null);setNotice('');};
  return <section className="empty-panel m3-rehearsal" aria-labelledby="m3-title">
    <h2 id="m3-title">M3 local publishing rehearsal</h2>
    <p>Synthetic account and sample photo only. Nothing is sent to Instagram. Uploads and AI generation are not yet available.</p>
    <div className="draft-actions">
      <label>Draft <select aria-label="Draft" value={draftId} disabled={busy} onChange={e=>{setDraftId(e.target.value);reset();}}>
        <option value="">Choose a draft</option>{drafts.map(d=><option key={d.id} value={d.id}>{d.title}</option>)}
      </select></label>
      <label>Optional local date and time <input type="datetime-local" value={schedule} disabled={busy}
        onChange={e=>{setSchedule(e.target.value);reset();}} /></label>
      <button className="outline-button" disabled={busy||!draftId} onClick={()=>void run(async()=>{
        reset();setPreview(await post<Preview>('preview',{draftId,dueAt:schedule?new Date(schedule).getTime():Date.now()}));
      })}>Review simulation</button>
      <button className="outline-button" disabled={busy} onClick={()=>void run(refresh)}>Refresh jobs</button>
    </div>
    {preview && <article className="draft-card">
      <div><h3>Exact preview · synthetic account</h3>
        <p>Sample photo: {preview.manifest.media}</p>
        <p className="draft-body" dir="auto">{preview.manifest.caption}</p>
        <p>{new Date(preview.manifest.dueAt).toLocaleString()} · {Intl.DateTimeFormat().resolvedOptions().timeZone}</p>
        {stale && <p role="alert">This draft changed. Review it again before approval.</p>}
        <p>The local process must be running. Use “Run due simulation” when the scheduled time arrives.</p>
      </div>
      <button className="primary-button" disabled={busy||stale} onClick={()=>void run(async()=>{
        const accepted=approval ?? {...(await post<{approval:{id:string}}>('approve',{
          draftId:preview.manifest.draftId,dueAt:preview.manifest.dueAt,digest:preview.digest})).approval,key:crypto.randomUUID()};
        setApproval(accepted);
        await post('enqueue',{approvalId:accepted.id,key:accepted.key});
        await refresh();setNotice('Approved and queued for simulation only.');
      })}>Approve exact preview and queue simulation</button>
    </article>}
    <div aria-live="polite">{notice}</div>
    {jobs.map(job=><article className="draft-card" key={job.id}>
      <p>{job.state==='simulated'?'Simulated publish complete':job.state} · {job.id.slice(0,8)}</p>
      {job.state==='scheduled' && <div className="draft-actions">
        <button className="outline-button" disabled={busy} onClick={()=>void run(async()=>{await post('dispatch',{jobId:job.id});await refresh();})}>Run due simulation</button>
        <button className="quiet-button" disabled={busy} onClick={()=>void run(async()=>{await post('cancel',{jobId:job.id});await refresh();})}>Cancel simulation</button>
      </div>}
    </article>)}
    {events.length>0 && <details><summary>Simulation audit history ({events.length})</summary>
      <ul>{events.map((event,index)=><li key={index}>{new Date(event.created_at).toLocaleString()} · {event.action} · {event.resource_id.slice(0,8)}</li>)}</ul>
    </details>}
  </section>;
}
