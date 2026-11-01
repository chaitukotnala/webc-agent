import assert from 'node:assert/strict';
export interface GatewayConfig {
 environment:'staging';enabled:boolean;audience:string;callerSubject:string;callerEmail:string;
 authorityOrigin:string;keyId:string;keyNotAfter:number;decoderVersion:string;
}
export function validateGatewayConfig(value:unknown):GatewayConfig{
 try{
  const c=value as GatewayConfig;
  assert.deepEqual(Object.keys(c).sort(),['environment','enabled','audience','callerSubject','callerEmail','authorityOrigin','keyId','keyNotAfter','decoderVersion'].sort());
  assert.equal(c.environment,'staging');assert.equal(typeof c.enabled,'boolean');
  assert.match(c.audience,/^https:\/\/[a-z0-9-]+\.a\.run\.app$/);
  assert.match(c.callerSubject,/^[0-9]{1,32}$/);assert.match(c.callerEmail,/^[a-z0-9-]+@[a-z0-9-]+\.iam\.gserviceaccount\.com$/);
  const u=new URL(c.authorityOrigin);assert.equal(u.protocol,'https:');assert.equal(u.origin,c.authorityOrigin);
  assert.match(c.keyId,/^[\w.-]{1,64}$/);assert.match(c.decoderVersion,/^[\w.-]{1,64}$/);
  assert.ok(Number.isSafeInteger(c.keyNotAfter)&&c.keyNotAfter>0);
  return Object.freeze({...c});
 }catch{throw Error('Gateway configuration rejected');}
}
