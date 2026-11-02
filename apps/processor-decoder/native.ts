import {spawn} from 'node:child_process';
import {FRAME_LIMIT,LIMIT,unpack,candidate} from './contract.ts';
import {computeMediaHash} from '@aiwebc/security';
/** Linux only. Fixed executable/module; byte-only stdio and no inherited credentials. */
export function nativeDecoder(){return {async decode(bytes:Uint8Array,signal?:AbortSignal){
 if(process.platform!=='linux'||signal?.aborted||bytes.length<1||bytes.length>LIMIT)throw Error('Decoder unavailable');
 const source=bytes.slice(),hash=await computeMediaHash(source);
 const frame=await new Promise<Uint8Array>((resolve,reject)=>{
  const child=spawn('/usr/local/bin/python',['-B','/opt/decoder/decoder.py'],{detached:true,stdio:['pipe','pipe','ignore'],
   env:{PATH:'/usr/local/bin:/usr/bin',PYTHONDONTWRITEBYTECODE:'1',TMPDIR:'/tmp'}});
  const parts:Buffer[]=[];let length=0,failed=false;
  const kill=()=>{failed=true;try{if(child.pid)process.kill(-child.pid,'SIGKILL');}catch{/* Already gone. */}};
  const timer=setTimeout(kill,6000);signal?.addEventListener('abort',kill,{once:true});if(signal?.aborted)kill();
  child.stdout.on('data',(part:Buffer)=>{length+=part.length;if(length>FRAME_LIMIT)kill();else parts.push(part);});
  child.stdin.on('error',()=>{kill();});child.on('error',()=>{clearTimeout(timer);signal?.removeEventListener('abort',kill);reject(Error('Decoder unavailable'));});
  child.on('close',code=>{clearTimeout(timer);signal?.removeEventListener('abort',kill);
   // A compromised parser may fork: terminate the entire dedicated process group, even on normal exit.
   try{if(child.pid)process.kill(-child.pid,'SIGKILL');}catch{/* Group already gone. */}
   if(failed||signal?.aborted||code!==0)reject(Error('Decoder unavailable'));else resolve(new Uint8Array(Buffer.concat(parts)));
  });child.stdin.end(source);
 });
 if(signal?.aborted)throw Error('Decoder unavailable');const result=unpack(frame);return candidate(result.receipt,result.bytes,hash);
}};}
