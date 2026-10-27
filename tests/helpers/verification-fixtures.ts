import {MediaStore} from '@aiwebc/data';
import {MediaVerificationService,type MediaVerificationProvider} from '../../apps/mcp-server/src/media-verification.ts';
import type {metaFixture} from './meta-photo-fixtures.ts';
/** Synthetic protocol evidence only, never a decoder/color/privacy oracle. */
export const syntheticInspector:MediaVerificationProvider={id:'synthetic-inspector',version:'1',assurance:'synthetic',async inspect(_bytes,input){return {
 sourceHash:input.sourceHash,outputHash:input.sourceHash,metadataHash:input.metadataHash,policy:input.policy,providerVersion:'1',
 checks:{decoded:true,privacy:true,resources:true,orientation:true,color:true,container:true,codecs:true,sync:true}};}};
export function verification(c:Pick<Awaited<ReturnType<typeof metaFixture>>,'db'|'storage'|'clock'>,provider:MediaVerificationProvider=syntheticInspector,db=c.db){return new MediaVerificationService({db,media:identity=>new MediaStore(db,identity,c.storage,c.clock),providers:{'image/jpeg':provider,'video/mp4':provider},synthetic:true,now:c.clock});}
