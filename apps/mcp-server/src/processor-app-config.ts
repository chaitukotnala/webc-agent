import type {Fetcher} from '@cloudflare/workers-types';
import {HttpError} from '@aiwebc/identity';
import {importStagingProcessorKeys} from './processor-staging-keys.ts';
import {stagingProcessorClientWithIssuer} from './processor-staging-client.ts';
import type {RawNormalizer} from './raw-media-processing.ts';

export interface ProcessorAppEnv {
 APP_ENV?:string;TRUSTED_MEDIA_PROCESSING_ENABLED?:string;
 PROCESSOR_ISSUER?:Pick<Fetcher,'fetch'>;PROCESSOR_AUTHORITY?:Pick<Fetcher,'fetch'>;
 PROCESSOR_AUTHORITY_ORIGIN?:string;PROCESSOR_PROVIDER_AUDIENCE?:string;
 PROCESSOR_SERVICE_ACCOUNT?:string;PROCESSOR_SERVICE_ACCOUNT_SUBJECT?:string;PROCESSOR_SERVICE_ORIGIN?:string;
 PROCESSOR_ISSUER_URI?:string;PROCESSOR_ISSUER_SUBJECT?:string;
 PROCESSOR_GRANT_KEY?:string;PROCESSOR_CHANNEL_KEY?:string;PROCESSOR_GRANT_KEY_ID?:string;
 PROCESSOR_GRANT_KEY_NOT_AFTER?:string;PROCESSOR_VERSION?:string;
}
// Matches the F9B authority template. It remains an inert staging placeholder until approved configuration replaces it.
import {STAGING_AUTHORITY_ORIGIN} from './processor-staging-keys.ts';
export {STAGING_AUTHORITY_ORIGIN};
export async function loadAppProcessor(env:ProcessorAppEnv,now:()=>number=Date.now,transport:typeof fetch=fetch):Promise<RawNormalizer|null>{
 if(env.TRUSTED_MEDIA_PROCESSING_ENABLED===undefined||env.TRUSTED_MEDIA_PROCESSING_ENABLED==='false')return null;
 try{
  if(env.TRUSTED_MEDIA_PROCESSING_ENABLED!=='true'||env.APP_ENV!=='staging'||
   typeof env.PROCESSOR_ISSUER?.fetch!=='function'||typeof env.PROCESSOR_AUTHORITY?.fetch!=='function'||
   env.PROCESSOR_AUTHORITY_ORIGIN!==STAGING_AUTHORITY_ORIGIN||
   !env.PROCESSOR_VERSION||!/^[\w.-]{1,100}$/.test(env.PROCESSOR_VERSION))throw Error();
  const keys=await importStagingProcessorKeys({grant:env.PROCESSOR_GRANT_KEY,channel:env.PROCESSOR_CHANNEL_KEY,
   keyId:env.PROCESSOR_GRANT_KEY_ID,notAfter:env.PROCESSOR_GRANT_KEY_NOT_AFTER},now);
  const client=stagingProcessorClientWithIssuer({providerAudience:env.PROCESSOR_PROVIDER_AUDIENCE!,
   serviceAccount:env.PROCESSOR_SERVICE_ACCOUNT!,serviceAccountSubject:env.PROCESSOR_SERVICE_ACCOUNT_SUBJECT!,
   serviceOrigin:env.PROCESSOR_SERVICE_ORIGIN!},{issuer:env.PROCESSOR_ISSUER_URI!,subject:env.PROCESSOR_ISSUER_SUBJECT!},
   env.PROCESSOR_ISSUER,keys,env.PROCESSOR_VERSION,transport,now);
  return {version:client.version,async normalize(source,context){
   if(env.TRUSTED_MEDIA_PROCESSING_ENABLED!=='true'||Number(env.PROCESSOR_GRANT_KEY_NOT_AFTER)<=now())throw Error('Processing unavailable');
   return client.normalize(source,context);
  }};
 }catch{throw new HttpError(503,'Processing configuration unavailable');}
}
