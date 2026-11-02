import {createServer,type IncomingMessage} from 'node:http';
import type {AddressInfo} from 'node:net';
import type {createProcessorGateway} from './gateway.ts';
type Gateway=ReturnType<typeof createProcessorGateway>;
/** No listener starts on import. Production composition must explicitly supply all capabilities. */
export function processorHttpServer(gateway:Pick<Gateway,'fetch'|'stop'>){
 const server=createServer({maxHeaderSize:8192,requestTimeout:10000,headersTimeout:5000},async(req,res)=>{
  const controller=new AbortController();
  const timer=setTimeout(()=>{controller.abort();req.destroy();},10000);
  req.on('aborted',()=>controller.abort());res.on('close',()=>{if(!res.writableEnded)controller.abort();});
  try{
   if(!req.url||!req.url.startsWith('/')||req.url.startsWith('//'))throw Error();
   const counts=new Map<string,number>();for(let i=0;i<req.rawHeaders.length;i+=2){
    const k=req.rawHeaders[i]!.toLowerCase();counts.set(k,(counts.get(k)??0)+1);}
   if([...counts.values()].some(n=>n!==1))throw Error();
   const headers=new Headers();for(const [k,v] of Object.entries(req.headers)){if(typeof v==='string')headers.set(k,v);}
   // Streaming adapter; gateway authenticates before consuming bounded image bytes.
   const body=req.method==='GET'||req.method==='HEAD'?undefined:new ReadableStream<Uint8Array>({
    async pull(c){const iterator=(req as IncomingMessage & {webIterator?:AsyncIterator<Buffer>});
     iterator.webIterator??=req[Symbol.asyncIterator]();const part=await iterator.webIterator.next();
     if(part.done)c.close();else c.enqueue(new Uint8Array(part.value));},
    cancel(){req.destroy();}
   });
   const request=new Request('https://processor.internal'+req.url,{method:req.method??'GET',headers,signal:controller.signal,
    ...(body?{body,duplex:'half'}:{})} as RequestInit);
   const response=await gateway.fetch(request);
   res.writeHead(response.status,Object.fromEntries(response.headers));
   res.end(new Uint8Array(await response.arrayBuffer()));
  }catch{if(!res.headersSent)res.writeHead(400,{'cache-control':'no-store'});res.end();}
  finally{clearTimeout(timer);}
 });
 server.maxRequestsPerSocket=1;server.keepAliveTimeout=1000;
 return {
  server,
  async listen(port=8080,host='0.0.0.0'){await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen(port,host,resolve);});return server.address() as AddressInfo;},
  async close(){gateway.stop();server.closeIdleConnections();
   const timer=setTimeout(()=>server.closeAllConnections(),5000);
   try{await new Promise<void>(resolve=>server.close(()=>resolve()));}finally{clearTimeout(timer);}
  }
 };
}
