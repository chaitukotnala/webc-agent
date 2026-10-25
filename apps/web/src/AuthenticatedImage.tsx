import {useEffect,useState} from 'react';
export function AuthenticatedImage({api,path,alt,className}:{api:<T>(path:string,init?:RequestInit)=>Promise<T>;path:string;alt:string;className?:string}) {
  const [src,setSrc]=useState(''),[error,setError]=useState(false);
  useEffect(()=>{
    let active=true,url='';const controller=new AbortController();setSrc('');setError(false);
    void api<Blob>(path,{headers:{accept:'image/jpeg'},signal:controller.signal}).then(blob=>{
      if(!active)return;
      if(!(blob instanceof Blob)||blob.type!=='image/jpeg')throw new Error('Image unavailable');
      url=URL.createObjectURL(blob);setSrc(url);
    }).catch(()=>{if(active)setError(true);});
    return()=>{active=false;controller.abort();if(url)URL.revokeObjectURL(url);};
  },[api,path]);
  return error?<span role="status">Image preview unavailable. Retry after checking access.</span>:
    src?<img src={src} alt={alt} className={className}/>:<span role="status">Loading image preview…</span>;
}
