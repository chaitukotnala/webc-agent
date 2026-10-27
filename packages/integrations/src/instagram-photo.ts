/** H028-B3 protocol boundary. No default/global fetch and no live application wiring. */
export type PhotoOutcome<T> = {kind:'success';value:T}|{kind:'rejected';reason:'permission'|'rate_limit'|'invalid_request';retryAfter:number}|{kind:'unknown';reason:'transport'|'response'};
export interface PhotoContext {accountId:string;accessToken:string;dispatchLease?:string}
export type ContainerState='IN_PROGRESS'|'FINISHED'|'ERROR'|'EXPIRED'|'PUBLISHED';
export interface PhotoProvider {
  readonly mode:'mock'|'meta';
  readonly reel?:{
    create(c:PhotoContext,input:{assetId:string;assetHash:string;caption:string;mediaType:'REELS';shareToFeed:false}):Promise<PhotoOutcome<{containerId:string}>>;
    verify(c:PhotoContext,id:string):Promise<PhotoOutcome<{mediaId:string;accountId:string}>>;
  };
  readonly carousel?:{
    createChild(c:PhotoContext,input:{assetId:string;assetHash:string;ordinal:number}):Promise<PhotoOutcome<{containerId:string}>>;
    createParent(c:PhotoContext,input:{children:string[];caption:string}):Promise<PhotoOutcome<{containerId:string}>>;
    verify(c:PhotoContext,id:string):Promise<PhotoOutcome<{mediaId:string;accountId:string}>>;
  };
  quota(c:PhotoContext):Promise<PhotoOutcome<{usage:number;total:number;duration:number}>>;
  createPhoto(c:PhotoContext,input:{imageUrl:string;caption:string}):Promise<PhotoOutcome<{containerId:string}>>;
  container(c:PhotoContext,id:string):Promise<PhotoOutcome<{status:ContainerState}>>;
  publish(c:PhotoContext,id:string):Promise<PhotoOutcome<{mediaId:string}>>;
  verifyMedia(c:PhotoContext,id:string):Promise<PhotoOutcome<{mediaId:string;accountId:string}>>;
}
const record=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const identifier=(x:unknown):x is string=>typeof x==='string'&&/^[1-9][0-9]{0,31}$/.test(x);
const integer=(x:unknown):x is number=>Number.isSafeInteger(x)&&Number(x)>=0;
const unknown=():PhotoOutcome<never>=>({kind:'unknown',reason:'response'});
export class MetaInstagramPhotoAdapter implements PhotoProvider {
  readonly mode:'mock'|'meta';
  readonly #transport:typeof fetch;
  readonly #authorize:((c:PhotoContext,path:string,params:Readonly<Record<string,string>>)=>Promise<boolean>)|undefined;
  constructor(transport:{kind:'mock';fetch:typeof fetch}|{kind:'meta';fetch:typeof fetch;
    authorize:(c:PhotoContext,path:string,params:Readonly<Record<string,string>>)=>Promise<boolean>}) {
    if(!['mock','meta'].includes(transport.kind)||typeof transport.fetch!=='function')throw new Error('Mock photo transport required');
    if(transport.kind==='meta'&&typeof transport.authorize!=='function')throw new Error('Photo transport unavailable');
    this.mode=transport.kind;
    this.#transport=transport.fetch;
    this.#authorize=transport.kind==='meta'?transport.authorize:undefined;
  }
  private async request(c:PhotoContext,path:string,params:Record<string,string>,mutation=false):Promise<PhotoOutcome<Record<string,unknown>>> {
    if(!identifier(c.accountId)||!c.accessToken||c.accessToken.length>8192||/[\r\n]/.test(c.accessToken)) return unknown();
    const url=new URL('https://graph.instagram.com/v25.0/'+path),controller=new AbortController();
    let timer:ReturnType<typeof setTimeout>|undefined;
    const bounded=new Promise<never>((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(new Error('timeout'));},10_000);});
    try {
      const work=async()=>{
        // Internal job broker revalidates the exact request after intent persistence, immediately before egress.
        if(this.#authorize&&!await this.#authorize(c,path,params))return {kind:'rejected' as const,reason:'permission' as const,retryAfter:60_000};
        if(controller.signal.aborted)return unknown();
        const body=new URLSearchParams(params);
        if(!mutation) url.search=body.toString();
        const response=await this.#transport(url,{method:mutation?'POST':'GET',headers:{Authorization:'Bearer '+c.accessToken,
          ...(mutation?{'Content-Type':'application/x-www-form-urlencoded'}:{})},...(mutation?{body:body.toString()}:{}),redirect:'manual',signal:controller.signal});
        if(response.redirected||(response.status>=300&&response.status<400)||response.type==='opaqueredirect') return unknown();
        if(Number(response.headers.get('content-length')??0)>65_536) {await response.body?.cancel();return unknown();}
        const reader=response.body?.getReader();if(!reader) return unknown();
        let length=0,text='';const decoder=new TextDecoder();
        for(;;) {const part=await reader.read();if(part.done)break;length+=part.value.length;if(length>65_536){await reader.cancel();return unknown();}text+=decoder.decode(part.value,{stream:true});}
        text+=decoder.decode();
        let raw:unknown;
        try {
          const parse = JSON.parse as (s: string, r?: (k: string, v: unknown, c?: { source?: string }) => unknown) => unknown;
          raw=parse(text,(key,value,context)=>typeof value==='number'&&(key==='id'||key==='creation_id'||key==='media_id')&&
            typeof context?.source==='string'&&/^\d{1,32}$/.test(context.source)?context.source:value);
        } catch { return unknown(); }
        if(!record(raw))return unknown();
        if(!response.ok) {
          // A structured 4xx rejection is definitive. 5xx, malformed errors and transport loss are uncertain.
          if(response.status===429||(response.status>=400&&response.status<500&&record(raw.error)&&integer(raw.error.code))) {
            const retry=response.headers.get('retry-after')??'';
            const delay=/^\d+$/.test(retry)?Number(retry)*1000:Date.parse(retry)-Date.now();
            const code=record(raw.error)&&integer(raw.error.code)?raw.error.code:0;
            return {kind:'rejected' as const,reason:response.status===429||[4,9,17,32,613].includes(code)?'rate_limit' as const:
              [10,190,200].includes(code)?'permission' as const:'invalid_request' as const,
              retryAfter:Number.isFinite(delay)&&delay>=0?Math.max(1000,Math.min(delay,86_400_000)):60_000};
          }return unknown();
        }
        if(raw.error!==undefined)return unknown();return {kind:'success' as const,value:raw};
      };
      return await Promise.race([work(),bounded]);
    }catch{return {kind:'unknown',reason:'transport'};}
    finally{clearTimeout(timer);controller.abort();}
  }
  async quota(c:PhotoContext):Promise<PhotoOutcome<{usage:number;total:number;duration:number}>> {
    const r=await this.request(c,c.accountId+'/content_publishing_limit',{fields:'config,quota_usage'});if(r.kind!=='success')return r;
    const data=r.value.data;if(!Array.isArray(data)||data.length!==1||!record(data[0]))return unknown();
    const q=data[0],config=q.config;
    if(!record(config)||!integer(q.quota_usage)||!integer(config.quota_total)||config.quota_total<1||config.quota_duration!==86400)return unknown();
    return {kind:'success',value:{usage:q.quota_usage,total:config.quota_total,duration:86400}};
  }
  async createPhoto(c:PhotoContext,input:{imageUrl:string;caption:string}):Promise<PhotoOutcome<{containerId:string}>> {
    // Meta mode accepts only the broker's persisted capability (checked by #authorize), never a client URL.
    if((this.mode==='mock'&&!/^https:\/\/media\.invalid\/photo\/[a-f0-9-]+$/.test(input.imageUrl))||
      input.imageUrl.length>2048||[...input.caption].length>2200||(input.caption.match(/#[\p{L}\p{N}_]+/gu)?.length??0)>30)return unknown();
    const r=await this.request(c,c.accountId+'/media',{image_url:input.imageUrl,caption:input.caption},true);
    return r.kind!=='success'?r:identifier(r.value.id)?{kind:'success',value:{containerId:r.value.id}}:unknown();
  }
  async container(c:PhotoContext,id:string):Promise<PhotoOutcome<{status:ContainerState}>> {
    if(!identifier(id))return unknown();const r=await this.request(c,id,{fields:'status_code'});
    return r.kind!=='success'?r:['IN_PROGRESS','FINISHED','ERROR','EXPIRED','PUBLISHED'].includes(String(r.value.status_code))?
      {kind:'success',value:{status:r.value.status_code as ContainerState}}:unknown();
  }
  async publish(c:PhotoContext,id:string):Promise<PhotoOutcome<{mediaId:string}>> {
    if(!identifier(id))return unknown();const r=await this.request(c,c.accountId+'/media_publish',{creation_id:id},true);
    return r.kind!=='success'?r:identifier(r.value.id)?{kind:'success',value:{mediaId:r.value.id}}:unknown();
  }
  async verifyMedia(c:PhotoContext,id:string):Promise<PhotoOutcome<{mediaId:string;accountId:string}>> {
    if(!identifier(id))return unknown();const r=await this.request(c,id,{fields:'id,owner,media_type'});
    return r.kind!=='success'?r:r.value.id===id&&r.value.media_type==='IMAGE'&&record(r.value.owner)&&r.value.owner.id===c.accountId?
      {kind:'success',value:{mediaId:id,accountId:c.accountId}}:unknown();
  }
}

