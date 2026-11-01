// M3-F9B owner tooling for the processor issuer ES256 keys. Local only: no network, no cloud or secret APIs.
// Private outputs are refused inside this repository and are never printed; only kids and paths are reported.
import {readFile,writeFile} from 'node:fs/promises';
import {resolve,relative,isAbsolute,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const REPO=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const KID=/^[A-Za-z0-9._-]{1,64}$/;
export const MAX_PRIVATE_KEYS=2,MAX_PUBLIC_KEYS=8;
function outsideRepo(path){const r=relative(REPO,resolve(path));return r.startsWith('..')||isAbsolute(r);}
function checkPrivate(k){
 if(!k||k.kty!=='EC'||k.crv!=='P-256'||typeof k.d!=='string'||typeof k.x!=='string'||typeof k.y!=='string'||!KID.test(k.kid??''))
  throw Error('Invalid private issuer key');
 return {kty:'EC',crv:'P-256',x:k.x,y:k.y,d:k.d,kid:k.kid,alg:'ES256',use:'sig'};
}
const publicOf=k=>({kty:'EC',crv:'P-256',x:k.x,y:k.y,kid:k.kid,alg:'ES256',use:'sig'});
async function writeNew(path,value,secret){
 if(secret&&!outsideRepo(path))throw Error('Private key output must be outside the repository');
 await writeFile(resolve(path),JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:secret?0o600:0o644});
}
async function readPrivate(paths){
 const keys=[];
 for(const p of paths){const doc=JSON.parse(await readFile(resolve(p),'utf8'));
  if(!Array.isArray(doc.keys))throw Error('Invalid private key file');keys.push(...doc.keys.map(checkPrivate));}
 if(new Set(keys.map(k=>k.kid)).size!==keys.length)throw Error('Duplicate kid');
 return keys;
}
export async function generate({kid,privateOut,publicOut}){
 if(!KID.test(kid??''))throw Error('Invalid kid');
 const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
 const jwk=checkPrivate({...await crypto.subtle.exportKey('jwk',pair.privateKey),kid});
 await writeNew(privateOut,{keys:[jwk]},true);
 await writeNew(publicOut,{keys:[publicOf(jwk)]},false);
 return {kid};
}
/** Issuer secret value: at most two private keys during a rotation overlap. */
export async function bundle({inputs,privateOut}){
 const keys=await readPrivate(inputs);
 if(keys.length<1||keys.length>MAX_PRIVATE_KEYS)throw Error('Issuer secret holds one or two keys');
 await writeNew(privateOut,{keys},true);
 return {kids:keys.map(k=>k.kid)};
}
/** Public JWKS for --jwk-json-path. Never contains private members. */
export async function jwks({inputs,publicOut}){
 const keys=(await readPrivate(inputs)).map(publicOf);
 if(keys.length<1||keys.length>MAX_PUBLIC_KEYS)throw Error('Google accepts at most eight uploaded keys');
 await writeNew(publicOut,{keys},false);
 return {kids:keys.map(k=>k.kid)};
}
function parse(argv){
 const [command,...rest]=argv,o={command,inputs:[]};
 for(let i=0;i<rest.length;i+=2){const [f,v]=[rest[i],rest[i+1]];if(v===undefined)throw Error('Missing value for '+f);
  if(f==='--kid')o.kid=v;else if(f==='--private-out')o.privateOut=v;else if(f==='--public-out')o.publicOut=v;
  else if(f==='--in')o.inputs.push(v);else throw Error('Unknown option '+f);}
 return o;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 try{
  const o=parse(process.argv.slice(2));
  const result=o.command==='generate'?await generate(o):o.command==='bundle'?await bundle(o):o.command==='jwks'?await jwks(o):null;
  if(!result)throw Error('Usage: generate --kid K --private-out P --public-out Q | bundle --in A [--in B] --private-out P | jwks --in A [--in B] --public-out Q');
  console.log(JSON.stringify(result));
 }catch(error){console.error(error instanceof Error?error.message:'Failed');process.exitCode=1;}
}
