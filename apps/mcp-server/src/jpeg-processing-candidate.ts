import type {Fetcher} from '@cloudflare/workers-types';
import {computeMediaHash,validateSourceJpeg,validateInstagramDerivative} from '@aiwebc/security';
import {assertPrivateJpegEnvelope} from './jpeg-privacy-envelope.ts';

export const JPEG_PROCESSING_POLICY='jpeg-srgb-normalize-v1';
/** Inactive private service contract. Candidate bytes require a NEW asset and approval.
 * Server-reviewed composition must separately accept a pinned processor and exact evidence.
 * Never call this with a previously stripped source and pretend its colour/orientation is known.
 */
export class PrivateJpegProcessingCandidate {
  readonly assurance='unaccepted' as const;
  private readonly binding:Pick<Fetcher,'fetch'>;
  private readonly version:string;
  constructor(binding:Pick<Fetcher,'fetch'>,version:string){
    if(!/^[a-zA-Z0-9_.-]{1,64}$/.test(version))throw new Error('Invalid processor version');
    this.binding=binding;this.version=version;
  }
  async normalize(source:Uint8Array){
    if(!(source instanceof Uint8Array)||source.length>2_000_000)throw new Error('JPEG processing unavailable');
    source=source.slice();
    validateSourceJpeg(source);
    const sourceHash=await computeMediaHash(source),controller=new AbortController();
    let timer:ReturnType<typeof setTimeout>|undefined;
    try{return await Promise.race([(async()=>{
      const response=await this.binding.fetch('https://media-processor.internal/v1/jpeg/normalize',{
        method:'POST',body:source.slice() as never,signal:controller.signal as never,redirect:'manual',
        headers:{'content-type':'image/jpeg','x-source-sha256':sourceHash,'x-processing-policy':JPEG_PROCESSING_POLICY}
      });
      if(response.status!==200||response.headers.get('content-type')!=='image/jpeg'||
         response.headers.get('x-source-sha256')!==sourceHash||response.headers.get('x-processing-policy')!==JPEG_PROCESSING_POLICY||
         response.headers.get('x-processor-version')!==this.version||!response.body)throw new Error();
      const reader=response.body.getReader(),parts:Uint8Array[]=[];let count=0;
      const abort=()=>{void reader.cancel().catch(()=>{});};controller.signal.addEventListener('abort',abort,{once:true});
      try{for(;;){if(controller.signal.aborted)throw new Error();const part=await reader.read();if(part.done)break;
        count+=part.value.byteLength;if(count>2_000_000)throw new Error();parts.push(part.value);}
      }finally{controller.signal.removeEventListener('abort',abort);await reader.cancel().catch(()=>{});}
      const bytes=new Uint8Array(count);let at=0;for(const part of parts){bytes.set(part,at);at+=part.length;}
      const outputHash=await computeMediaHash(bytes),shape=validateInstagramDerivative(bytes);assertPrivateJpegEnvelope(bytes);
      if(outputHash!==response.headers.get('x-output-sha256')||controller.signal.aborted)throw new Error();
      return {bytes,sourceHash,outputHash,width:shape.width,height:shape.height,policy:JPEG_PROCESSING_POLICY,
        providerVersion:this.version,assurance:this.assurance,publishEligible:false as const};
    })(),new Promise<never>((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(new Error());},10000);})]);
    }catch{throw new Error('JPEG processing unavailable');}finally{clearTimeout(timer);controller.abort();}
  }
}
