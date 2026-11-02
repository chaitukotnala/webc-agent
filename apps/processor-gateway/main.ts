import {readFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {validateGatewayConfig} from './config.ts';
import {googleCallerVerifier,googlePublicKeys} from './google-identity.ts';
import {createProcessorGateway} from './gateway.ts';
import {processorHttpServer} from './http-server.ts';
import {ProcessorBroker,type IsolatedJpegDecoder} from '../mcp-server/src/processor-broker.ts';
import {ProcessorBrokerBinding} from '../mcp-server/src/processor-broker-transport.ts';
import {RemoteProcessorAuthority} from '../mcp-server/src/processor-shared-authority.ts';
/** Image entrypoint: mounts/config are owner-provisioned. Never loads dotenv or Google private keys. */
async function start(){
 const config=validateGatewayConfig(JSON.parse(await readFile('/var/run/processor/config.json','utf8')));
 // F9B/F6: the gateway holds only the channel key (response MACs, authority proof checks), never the grant key.
 const material=new Uint8Array(await readFile('/var/run/secrets/processor-channel/key'));
 if(material.length!==32||config.keyNotAfter<=Date.now())throw Error();
 const key=await crypto.subtle.importKey('raw',material,{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);material.fill(0);
 const keys=new Map([[config.keyId,{key,notAfter:config.keyNotAfter}]]);
 const enabled=()=>config.enabled&&!existsSync('/tmp/processor-stop');
 // There is deliberately NO same-process/native decoder fallback.
 // This fixed reviewed module must implement an independently accepted sandbox transport.
 const modulePath='./accepted-decoder.mjs';
 let adapter:{decoder:IsolatedJpegDecoder;ready:()=>Promise<boolean>}|undefined;
 try{adapter=await import(modulePath);}catch{adapter=undefined;}
 const decoder:IsolatedJpegDecoder={async decode(bytes,signal){
  if(!adapter||!await adapter.ready()||!enabled())throw Error('Decoder unavailable');
  return adapter.decoder.decode(bytes,signal);
 }};
 const authority=new RemoteProcessorAuthority(config.authorityOrigin,keys,fetch);
 const binding=new ProcessorBrokerBinding(new ProcessorBroker(authority,decoder),keys);
 const gateway=createProcessorGateway('staging',{binding,enabled,
  diagnosticsEnabled:config.diagnosticsEnabled===true,
  diagnosticSink:snapshot=>console.info(JSON.stringify(snapshot)),
  ready:async()=>!!adapter&&config.keyNotAfter>Date.now()&&await adapter.ready(),
  verifyCaller:googleCallerVerifier({audience:config.audience,subject:config.callerSubject,email:config.callerEmail},googlePublicKeys(fetch))});
 const listener=processorHttpServer(gateway);
 const port=Number(process.env.PORT??'8080');if(!Number.isInteger(port)||port<1||port>65535)throw Error();
 await listener.listen(port);
 for(const event of ['SIGTERM','SIGINT'] as const)process.once(event,()=>{void listener.close().then(()=>{process.exitCode=0;});});
}
start().catch(()=>{console.error('Processor startup rejected');process.exitCode=1;});
