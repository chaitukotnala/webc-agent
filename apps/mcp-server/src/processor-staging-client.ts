import type {ProcessorCloudConfig,SubjectTokenIssuer} from './processor-cloud-auth.ts';
import {CloudRunProcessorTransport} from './processor-cloud-auth.ts';
import {RemoteBrokeredJpegProcessor} from './processor-broker-transport.ts';
/** Explicit server-only composition. Not wired into Worker routes or enabled by a flag alone. */
export function stagingProcessorClient(config:ProcessorCloudConfig,key:CryptoKey,keyId:string,version:string,
 issuer:SubjectTokenIssuer,transport:typeof fetch,now:()=>number=Date.now){
 return new RemoteBrokeredJpegProcessor(new CloudRunProcessorTransport(config,issuer,transport,now),key,keyId,'staging',version,now);
}
