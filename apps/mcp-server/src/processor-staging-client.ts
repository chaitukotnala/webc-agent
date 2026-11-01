import type {Fetcher} from '@cloudflare/workers-types';
import type {ProcessorCloudConfig,SubjectTokenIssuer} from './processor-cloud-auth.ts';
import {CloudRunProcessorTransport} from './processor-cloud-auth.ts';
import {RemoteBrokeredJpegProcessor} from './processor-broker-transport.ts';
import {serviceBindingSubjectIssuer,type IssuerExpectation} from './processor-issuer-client.ts';
/** Explicit server-only composition. Not wired into Worker routes or enabled by a flag alone.
 * responseKey is the channel key; it must differ from the grant key in staging (F9B/F6).
 */
export function stagingProcessorClient(config:ProcessorCloudConfig,key:CryptoKey,keyId:string,version:string,
 issuer:SubjectTokenIssuer,transport:typeof fetch,now:()=>number=Date.now,responseKey:CryptoKey=key){
 return new RemoteBrokeredJpegProcessor(new CloudRunProcessorTransport(config,issuer,transport,now),key,keyId,'staging',version,now,responseKey);
}
/** F9B composition: route-less issuer Worker over a service binding, distinct grant/channel keys. */
export function stagingProcessorClientWithIssuer(config:ProcessorCloudConfig,issuer:Omit<IssuerExpectation,'providerAudience'>,
 issuerBinding:Pick<Fetcher,'fetch'>,keys:{keyId:string;grantKey:CryptoKey;channelKey:CryptoKey},version:string,
 transport:typeof fetch,now:()=>number=Date.now){
 if(keys.grantKey===keys.channelKey)throw Error('Processor configuration unavailable');
 const subject=serviceBindingSubjectIssuer(issuerBinding,{...issuer,providerAudience:config.providerAudience},now);
 return stagingProcessorClient(config,keys.grantKey,keys.keyId,version,subject,transport,now,keys.channelKey);
}
