export async function readBounded(response:Request|Response,limit:number,signal:AbortSignal){
 if(!response.body)throw Error('Body unavailable');
 const reader=response.body.getReader(),parts:Uint8Array[]=[];let count=0;
 const cancel=()=>{void reader.cancel().catch(()=>{});};signal.addEventListener('abort',cancel,{once:true});
 try{for(;;){if(signal.aborted)throw Error();const part=await reader.read();if(part.done)break;
  count+=part.value.length;if(count>limit)throw Error();parts.push(part.value);}
  if(signal.aborted)throw Error();const bytes=new Uint8Array(count);let offset=0;
  for(const part of parts){bytes.set(part,offset);offset+=part.length;}return bytes;
 }finally{signal.removeEventListener('abort',cancel);await reader.cancel().catch(()=>{});}
}
export async function deadline<T>(action:(signal:AbortSignal)=>Promise<T>,parent?:AbortSignal,ms=10000):Promise<T>{
 const controller=new AbortController();const abort=()=>controller.abort();
 parent?.addEventListener('abort',abort,{once:true});if(parent?.aborted)controller.abort();
 let timer:ReturnType<typeof setTimeout>|undefined;
 try{return await Promise.race([action(controller.signal),new Promise<never>((_,reject)=>{
  timer=setTimeout(()=>{controller.abort();reject(Error('Processor deadline'));},ms);
 })]);}finally{clearTimeout(timer);controller.abort();parent?.removeEventListener('abort',abort);}
}
