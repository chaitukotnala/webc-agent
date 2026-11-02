import assert from 'node:assert/strict';
import {remoteDecoderConfig,type RemoteDecoderConfig} from './accepted-decoder.ts';
import {isStagingAuthorityOrigin} from '../mcp-server/src/processor-staging-keys.ts';
export interface GatewayConfig {
 environment:'staging';enabled:boolean;diagnosticsEnabled?:boolean;audience:string;callerSubject:string;callerEmail:string;
 decoder?:RemoteDecoderConfig;authorityOrigin:string;keyId:string;keyNotAfter:number;decoderVersion:string;
}
export function validateGatewayConfig(value:unknown):GatewayConfig{
 try{
  const c=value as GatewayConfig;
  assert.deepEqual(Object.keys(c).filter(k=>k!=='diagnosticsEnabled'&&k!=='decoder').sort(),['environment','enabled','audience','callerSubject','callerEmail','authorityOrigin','keyId','keyNotAfter','decoderVersion'].sort());
  assert.ok(c.diagnosticsEnabled===undefined||typeof c.diagnosticsEnabled==='boolean');
  if(c.decoder!==undefined)remoteDecoderConfig(c.decoder);
  assert.equal(c.environment,'staging');assert.equal(typeof c.enabled,'boolean');
  assert.match(c.audience,/^https:\/\/[a-z0-9-]+\.a\.run\.app$/);
  assert.match(c.callerSubject,/^[0-9]{1,32}$/);assert.match(c.callerEmail,/^[a-z0-9-]+@[a-z0-9-]+\.iam\.gserviceaccount\.com$/);
  assert.ok(isStagingAuthorityOrigin(c.authorityOrigin));
  assert.match(c.keyId,/^[\w.-]{1,64}$/);assert.match(c.decoderVersion,/^[\w.-]{1,64}$/);
  assert.ok(Number.isSafeInteger(c.keyNotAfter)&&c.keyNotAfter>0);
  return Object.freeze({...c,diagnosticsEnabled:c.diagnosticsEnabled??false});
 }catch{throw Error('Gateway configuration rejected');}
}
