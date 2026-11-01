import {createLocalJWKSet,jwtVerify,type JSONWebKeySet,type JWK} from 'jose';
export const AUD='https://iam.googleapis.com/projects/123456789/locations/global/workloadIdentityPools/webc-staging-pool/providers/cf-worker-issuer';
export const PROVIDER=AUD.slice('https:'.length);
export const ISS='https://processor-issuer.webc-staging.example.invalid';
export const SUB='cf-worker:webc-agent-staging:media-processor';
/** Ephemeral test-only P-256 key; never persisted. */
export async function issuerKey(kid:string){
 const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
 const priv={...await crypto.subtle.exportKey('jwk',pair.privateKey),kid} as JWK & {kid:string};
 return {priv,pub:{kty:'EC',crv:'P-256',x:priv.x!,y:priv.y!,kid,alg:'ES256',use:'sig'} as JWK};
}
export const issuerEnv=(keys:JWK[],active:string,patch:Record<string,string|undefined>={})=>({APP_ENV:'staging',PROCESSOR_ISSUER_ENABLED:'true',
 PROCESSOR_ISSUER_URI:ISS,PROCESSOR_ISSUER_SUBJECT:SUB,PROCESSOR_ISSUER_AUDIENCE:AUD,PROCESSOR_ISSUER_ACTIVE_KID:active,
 PROCESSOR_ISSUER_PRIVATE_KEYS:JSON.stringify({keys}),...patch});
/** Local simulation of Google STS acceptance rules (signature, alg, iss, default aud, lifetime, attribute condition).
 * This is not evidence of Google acceptance.
 */
export async function stsSimulate(token:string,jwks:{keys:JWK[]},now:number,condition={sub:SUB,env:'staging'}){
 const {payload}=await jwtVerify(token,createLocalJWKSet(jwks as JSONWebKeySet),{algorithms:['ES256','RS256'],issuer:ISS,audience:AUD,
  currentDate:new Date(now),requiredClaims:['exp','iat']});
 if(payload.exp!-payload.iat!>86400||payload.sub!==condition.sub||payload.env!==condition.env)throw Error('STS condition rejected');
 return payload;
}
