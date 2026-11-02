import type {RemoteDecoderConfig} from './accepted-decoder.ts';
import type {IsolatedJpegDecoder} from '../mcp-server/src/processor-broker.ts';
export async function loadDecoderAdapter(config:RemoteDecoderConfig|undefined,loader:()=>Promise<unknown>){
 if(!config)return undefined;
 try{const module=await loader() as {createAcceptedDecoder:(c:RemoteDecoderConfig)=>{decoder:IsolatedJpegDecoder;ready:()=>Promise<boolean>}};
  const adapter=module.createAcceptedDecoder(config);if(typeof adapter.ready!=='function'||typeof adapter.decoder?.decode!=='function')throw Error();return adapter;
 }catch{return undefined;}
}
