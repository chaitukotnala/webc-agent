import {useEffect,useState} from 'react';
export function AuthenticatedVideo({api,path,label}:{api:<T>(path:string,init?:RequestInit)=>Promise<T>;path:string;label:string}) {
  const [src,setSrc]=useState(''),[error,setError]=useState(false);
  useEffect(()=>{
    let active=true,url='';const controller=new AbortController();setSrc('');setError(false);
    void api<Blob>(path,{headers:{accept:'video/mp4'},signal:controller.signal}).then(blob=>{
      if(!active)return;if(!(blob instanceof Blob)||blob.type!=='video/mp4'||blob.size>2_000_000)throw new Error('Video unavailable');
      url=URL.createObjectURL(blob);setSrc(url);
    }).catch(()=>{if(active)setError(true);});
    return()=>{active=false;controller.abort();if(url)URL.revokeObjectURL(url);};
  },[api,path]);
  return error?<span role="status">Video preview unavailable or unsupported by this browser.</span>:src?
    <video className="reel-preview" aria-label={label} src={src} controls playsInline preload="metadata" onError={()=>setError(true)}/>:
    <span role="status">Loading private video…</span>;
}
