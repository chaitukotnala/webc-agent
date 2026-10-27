import {useRef,useState} from 'react';
export function VideoUpload({org,api,onUploaded,disabled=false}:{org:string;api:<T>(path:string,init?:RequestInit)=>Promise<T>;onUploaded:()=>void;disabled?:boolean}) {
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const retry=useRef<{file:File;intent:string}|null>(null);
 async function upload(file:File){
  if(busy)return;setError('');setNotice('');
  if(file.size<1||file.size>2_000_000){setError('Video must be at most 2,000,000 bytes.');return;}
  setBusy(true);const prefix=`/api/organizations/${encodeURIComponent(org)}/media`;
  try{
   let id=retry.current?.file===file?retry.current.intent:undefined;
   if(!id){const r=await api<{intent:{id:string}}>(prefix+'/intent',{method:'POST',body:JSON.stringify({expectedMime:'video/mp4',maxBytes:file.size})});id=r.intent.id;retry.current={file,intent:id};}
   await api(prefix+'/upload?intent='+encodeURIComponent(id)+'&filename='+encodeURIComponent(file.name),{method:'POST',headers:{'content-type':'video/mp4'},body:file});
   retry.current=null;setNotice('Private video stored. Container metadata is unverified; mock use only.');onUploaded();
  }catch(e){setError(e instanceof Error?e.message:'Video upload unavailable.');}finally{setBusy(false);}
 }
 return <section className="video-upload" aria-label="Private Reel upload">
  <label className="field-label">Upload Reel video (local mock only)<input aria-label="Upload Reel video" type="file" accept="video/mp4,.mp4" disabled={disabled||busy} onChange={e=>{const f=e.target.files?.[0];if(f)void upload(f);e.target.value='';}}/></label>
  <p className="field-help">MP4 / H.264, optional AAC, 3–60 seconds, 23–60 fps, portrait 9:16, maximum 2 MB. No metadata stripping or trusted decoding; use synthetic clips without personal data. Live publishing is blocked.</p>
  {busy&&<p role="status">Checking and storing private video…</p>}{notice&&<p role="status">{notice}</p>}
  {error&&<p role="alert">{error}</p>}
  {error&&retry.current&&<button type="button" disabled={busy||disabled} onClick={()=>{if(retry.current)void upload(retry.current.file);}}>Retry same video upload</button>}
 </section>;
}
