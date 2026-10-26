import {Miniflare,convertV4MiniflareOptions} from 'miniflare';
import {generateKeyPairSync,createSign,randomBytes} from 'node:crypto';
import {readFile,readdir,mkdir,writeFile} from 'node:fs/promises';
import {resolve,relative} from 'node:path';
import {Store} from '../packages/data/src/index.ts';
import {CredentialCipher,hashInstagramUserId,INSTAGRAM_PUBLISHING_CIPHER_PURPOSE} from '../packages/security/src/index.ts';

/** Isolated synthetic database, R2 and session. Never reads owner env/credentials. */
export async function localStudioHarness({fakeClock=false}={}) {
  const dir=resolve('work/local-studio',crypto.randomUUID());await mkdir(dir,{recursive:true});
  const keys=generateKeyPairSync('rsa',{modulusLength:2048,publicKeyEncoding:{type:'spki',format:'pem'},privateKeyEncoding:{type:'pkcs8',format:'pem'}});
  const secret=randomBytes(32),owner={subject:'user_local_studio_owner',tokenId:'local-studio-session'},admin={subject:'user_local_studio_admin',tokenId:'local-admin-session'},other={subject:'user_local_studio_other',tokenId:'local-other-session'};
  let now=Date.now(),outbound=0;
  const issuer='https://synthetic-studio.clerk.accounts.dev';
  function token(subject=owner.subject) {
    const sec=Math.floor(Date.now()/1000),encode=v=>Buffer.from(JSON.stringify(v)).toString('base64url');
    const payload=encode({alg:'RS256',typ:'JWT'})+'.'+encode({iss:issuer,aud:'http://127.0.0.1:8788',azp:'http://127.0.0.1:5173',sub:subject,jti:'synthetic-studio-session',iat:sec,nbf:sec-1,exp:sec+3600,sts:'active'});
    const signer=createSign('RSA-SHA256');signer.update(payload);signer.end();return payload+'.'+signer.sign(keys.privateKey,'base64url');
  }
  const options={modules:true,compatibilityDate:'2026-10-22',host:'127.0.0.1',port:0,
    d1Databases:{DB:'local-studio'},d1Persist:resolve(dir,'d1'),r2Buckets:{MEDIA_BUCKET:'synthetic-media'},r2Persist:resolve(dir,'r2'),
    outboundService:()=>{outbound++;throw new Error('External network prohibited in local Studio');},
    bindings:{APP_ENV:'local',LOCAL_STUDIO_MOCK:'true',PUBLISHING_SCHEDULER_MOCK:'true',LOCAL_STUDIO_KEY:secret.toString('hex'),
      CLERK_JWT_KEY:keys.publicKey,CLERK_ISSUER:issuer,CLERK_AUDIENCE:'http://127.0.0.1:8788',MEDIA_STORAGE_MODE:'r2'}};
  const mf=new Miniflare(convertV4MiniflareOptions({...options,script:'export default {}'}));
  try {
    let db=await mf.getD1Database('DB');
    for(const f of (await readdir('migrations')).filter(f=>f.endsWith('.sql')).sort()) {
      const sql=(await readFile('migrations/'+f,'utf8')).replace(/^\s*--.*$/gm,'');
      for(const stmt of sql.match(/\s*CREATE TRIGGER[\s\S]*?\nEND;|(?!\s*CREATE TRIGGER)[^;]+;/g)??[])await db.prepare(stmt).run();
    }
    const store=new Store(db,owner);await store.registerSelf();const org=(await store.createOrganization('Local Synthetic Studio')).id;
    await new Store(db,admin).registerSelf();await store.setMember(org,admin.subject,'admin');
    const foreign=new Store(db,other);await foreign.registerSelf();const otherOrg=(await foreign.createOrganization('Other Synthetic Tenant')).id;
    const cipher=await CredentialCipher.create(secret,'local-studio-fixture'),connectionId=crypto.randomUUID(),expires=now+9*86400000;
    await db.prepare(`INSERT INTO instagram_credentials(organization_id,id,actor_id,ciphertext,expires_at,scope,consent,provider_user_hash,connected_at)
      VALUES(?,?,?,?,?,'instagram_business_basic','profile-v1',?,?)`).bind(org,connectionId,owner.subject,await cipher.seal(org,connectionId,'synthetic-basic'),expires,await hashInstagramUserId('1111'),now).run();
    await db.prepare(`INSERT INTO instagram_publishing_grants(organization_id,connection_id,actor_id,state,granted_scopes,account_type,publishing_account_id,app_scoped_user_id,connection_generation,ciphertext,expires_at,issued_at,verified_at,created_at,updated_at)
      VALUES(?,?,?,'verified',?,'BUSINESS','2222','1111',1,?,?,?,?,?,?)`).bind(org,connectionId,owner.subject,JSON.stringify(['instagram_business_basic','instagram_business_content_publish']),await cipher.seal(org,connectionId,'synthetic-publish',INSTAGRAM_PUBLISHING_CIPHER_PURPOSE),expires,now,now,now,now).run();
    const shim=resolve(dir,'worker.js');
    await writeFile(shim,`import worker from ${JSON.stringify(relative(dir,resolve('dist/worker/index.js')).replaceAll('\\','/'))};
      export default {scheduled(controller,env){return worker.scheduled(controller,env);},fetch(request,env){const u=new URL(request.url);u.host='127.0.0.1:8788';const r=new Request(u,request);r.headers.set('host',u.host);return worker.fetch(r,env);}};`);
    const modules=[{type:'ESModule',path:shim},{type:'ESModule',path:resolve('dist/worker/index.js')}];
    let base,instance=0;
    const start=async()=>{await mf.setOptions(convertV4MiniflareOptions({...options,bindings:{...options.bindings,LOCAL_STUDIO_INSTANCE:String(++instance),...(fakeClock?{LOCAL_STUDIO_NOW:String(now)}:{})},modules}));base=(await mf.ready).origin;db=await mf.getD1Database('DB');};
    await start();
    return {mf,get db(){return db;},org,otherOrg,connectionId,owner,admin,other,token,get base(){return base;},get now(){return now;},
      tick:async()=>{const worker=await mf.getWorker();await worker.scheduled({scheduledTime:now,cron:'* * * * *'});},outbound:()=>outbound,advance:async(ms)=>{fakeClock=true;now+=ms;await start();},restart:start,dispose:()=>mf.dispose()};
  }catch(e){await mf.dispose();throw e;}
}

export async function localStudioBrowserServer(h) {
  const {createServer}=await import('vite');
  const fixture=`import React from 'react';
    const getToken=async()=>${JSON.stringify(h.token())};
    export const useAuth=()=>({getToken,isLoaded:true,isSignedIn:true,userId:'user_local_studio_owner'});
    export const useClerk=()=>({signOut:async()=>{}});
    export const SignIn=()=>React.createElement('p',null,'Local synthetic session');
    export const ClerkProvider=({children})=>children;`;
  const server=await createServer({configFile:false,root:resolve('apps/web'),envDir:resolve('work/local-studio/empty-env'),
    define:{'import.meta.env.VITE_CLERK_PUBLISHABLE_KEY':JSON.stringify('synthetic-local-studio'),'import.meta.env.VITE_API_URL':JSON.stringify(h.base)},
    plugins:[{name:'isolated-synthetic-session',enforce:'pre',resolveId(id){if(id==='@clerk/react')return '\0synthetic-local-session';},load(id){if(id==='\0synthetic-local-session')return fixture;}}],
    server:{host:'127.0.0.1',port:5173,strictPort:true}});
  await server.listen();return server;
}
