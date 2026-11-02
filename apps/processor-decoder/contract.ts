import {computeMediaHash,validateInstagramDerivative} from '@aiwebc/security';
import {assertPrivateJpegEnvelope} from '../mcp-server/src/jpeg-privacy-envelope.ts';
import type {NormalizedCandidate} from '../mcp-server/src/raw-media-processing.ts';
export const LIMIT=2_000_000,FRAME_LIMIT=2_004_100,POLICY='jpeg-srgb-normalize-v1',VERSION='pillow-13.0.0-f6-1';
export const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
export const ORIGIN=/^https:\/\/[a-z0-9-]+\.a\.run\.app$/;
export const DIGEST=/^sha256:[a-f0-9]{64}$/;
export interface DecoderReceipt {schema:1;requestId:string;issuedAt:number;artifactDigest:string;sourceHash:string;outputHash:string;width:number;height:number;policy:string;providerVersion:string;assurance:'unaccepted';publishEligible:false}
export function unpack(frame:Uint8Array){
 if(frame.length<5||frame.length>FRAME_LIMIT)throw Error('Decoder result rejected');
 const size=new DataView(frame.buffer,frame.byteOffset,frame.byteLength).getUint32(0);
 if(size<1||size>4096||frame.length-size-4<1||frame.length-size-4>LIMIT)throw Error('Decoder result rejected');
 return {receipt:JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(frame.subarray(4,4+size))) as unknown,bytes:frame.slice(4+size)};
}
export function pack(receipt:unknown,bytes:Uint8Array){
 const json=new TextEncoder().encode(JSON.stringify(receipt));if(json.length>4096||!bytes.length||bytes.length>LIMIT)throw Error('Decoder result rejected');
 const frame=new Uint8Array(4+json.length+bytes.length);new DataView(frame.buffer).setUint32(0,json.length);frame.set(json,4);frame.set(bytes,4+json.length);return frame;
}
export async function candidate(value:unknown,bytes:Uint8Array,sourceHash:string):Promise<NormalizedCandidate>{
 const r=value as NormalizedCandidate;
 if(!r||r.sourceHash!==sourceHash||r.outputHash!==await computeMediaHash(bytes)||r.policy!==POLICY||r.providerVersion!==VERSION||r.assurance!=='unaccepted'||r.publishEligible!==false)throw Error('Decoder result rejected');
 const shape=validateInstagramDerivative(bytes);assertPrivateJpegEnvelope(bytes);
 if(!Number.isInteger(r.width)||!Number.isInteger(r.height)||r.width!==shape.width||r.height!==shape.height||r.width*r.height>2_592_000)throw Error('Decoder result rejected');
 return {bytes,sourceHash:r.sourceHash,outputHash:r.outputHash,width:r.width,height:r.height,policy:r.policy,providerVersion:r.providerVersion,assurance:'unaccepted',publishEligible:false};
}
