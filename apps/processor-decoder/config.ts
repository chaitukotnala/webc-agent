import type {JSONWebKeySet} from 'jose';
import {ORIGIN,DIGEST} from './contract.ts';
export interface DecoderConfig {environment:'staging';enabled:boolean;isolationAccepted:boolean;audience:string;callerSubject:string;callerEmail:string;artifactDigest:string;publicKeys:JSONWebKeySet;publicKeysNotAfter:number}
export function decoderConfig(value:unknown):DecoderConfig{
 try{const c=value as DecoderConfig;
 if(Object.keys(c).sort().join(',')!==['environment','enabled','isolationAccepted','audience','callerSubject','callerEmail','artifactDigest','publicKeys','publicKeysNotAfter'].sort().join(',')||c.environment!=='staging'||typeof c.enabled!=='boolean'||typeof c.isolationAccepted!=='boolean'||!ORIGIN.test(c.audience)||!/^\d{1,32}$/.test(c.callerSubject)||! /^[a-z0-9-]+@[a-z0-9-]+\.iam\.gserviceaccount\.com$/.test(c.callerEmail)||!DIGEST.test(c.artifactDigest)||!Number.isSafeInteger(c.publicKeysNotAfter)||!Array.isArray(c.publicKeys.keys)||c.publicKeys.keys.length>16||c.publicKeys.keys.some(k=>k.kty!=='RSA'||k.alg!=='RS256'||typeof k.kid!=='string'||typeof k.n!=='string'||typeof k.e!=='string'||Object.keys(k).some(x=>!['kty','alg','kid','n','e','use','x5c','x5t','x5t#S256'].includes(x))))throw Error();
 if(new Set(c.publicKeys.keys.map(k=>k.kid)).size!==c.publicKeys.keys.length)throw Error();
 return Object.freeze(structuredClone(c));}catch{throw Error('Decoder configuration rejected');}
}
