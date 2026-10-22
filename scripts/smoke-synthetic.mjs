import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { generateKeyPairSync, createSign } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { resolve, dirname } from 'node:path';
import assert from 'node:assert/strict';

// Entirely synthetic session signed with an ephemeral key. No environment credential files are read.
const keys=generateKeyPairSync('rsa',{modulusLength:2048,publicKeyEncoding:{type:'spki',format:'pem'},privateKeyEncoding:{type:'pkcs8',format:'pem'}});
const now=Math.floor(Date.now()/1000);
const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
const payload=encode({alg:'RS256',typ:'JWT'})+'.'+encode({
  iss:'https://synthetic-smoke.clerk.accounts.dev',aud:'http://127.0.0.1:8788',azp:'http://127.0.0.1:5173',
  sub:'user_synthetic_smoke',jti:'synthetic-smoke-session',iat:now,nbf:now-1,exp:now+300,sts:'active'
});
const signer=createSign('RSA-SHA256'); signer.update(payload); signer.end();
const token=payload+'.'+signer.sign(keys.privateKey,'base64url');
const options={
  modules:true,compatibilityDate:'2026-10-22',
  host:'127.0.0.1',port:0,d1Databases:{DB:'synthetic-smoke-'+crypto.randomUUID()},
  bindings:{ APP_ENV:'local',CLERK_JWT_KEY:keys.publicKey,CLERK_ISSUER:'https://synthetic-smoke.clerk.accounts.dev',CLERK_AUDIENCE:'http://127.0.0.1:8788' }
};
const {host,port,...bootstrap}=options;
const mf=new Miniflare(convertV4MiniflareOptions({...bootstrap,script:'export default {}'}));
try {
  await mf.ready;
  const db=await mf.getD1Database('DB');
  for(const file of ['0001_identity_tenancy.sql','0002_instagram_foundation.sql','0003_instagram_browser_binding.sql','0004_instagram_token_lifecycle.sql','0005_instagram_provider_callbacks.sql','0006_instagram_callback_checks.sql']) {
    const sql=await readFile('migrations/'+file,'utf8');
    for(const statement of sql.match(/\s*CREATE TRIGGER[\s\S]*?\nEND;|(?!\s*CREATE TRIGGER)[^;]+;/g) ?? [])
      await db.prepare(statement).run();
  }
  await mkdir('work',{recursive:true});
  // Transport-only test shim: the isolated listener uses a free port while the unmodified
  // application still sees its strictly allowlisted local origin. Never installed in app routes.
  await writeFile('work/synthetic-smoke-worker.js', [
    "import worker from '../dist/worker/index.js';",
    "export default { async fetch(request,env) {",
    "const url=new URL(request.url); url.host='127.0.0.1:8788';",
    "const rewritten=new Request(url.href,request); rewritten.headers.set('host','127.0.0.1:8788');",
    "return worker.fetch(rewritten,env); } };"
  ].join('\n'));
  await mf.setOptions(convertV4MiniflareOptions({...options,modules:[{type:'ESModule',path:resolve('work/synthetic-smoke-worker.js')},{type:'ESModule',path:resolve('dist/worker/index.js')}]}));
  const base=(await mf.ready).origin;
  const created=await fetch(base+'/api/organizations',{
    method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},
    body:JSON.stringify({name:'Synthetic smoke studio'})
  });
  assert.equal(created.status,201);
  const {organization}=await created.json();
  // Invoke the existing npm smoke command with ephemeral, synthetic credentials only.
  const npmCli=resolve(dirname(process.execPath),'node_modules/npm/bin/npm-cli.js');
  await new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,[npmCli,'run','smoke'],{stdio:'inherit',env:{
      ...process.env,SMOKE_BASE_URL:base,SMOKE_BEARER_TOKEN:token,SMOKE_ORGANIZATION_ID:organization.id
    }});
    child.once('error',reject);
    child.once('exit',code=>code===0?resolve():reject(new Error('Synthetic local smoke failed')));
  });
  console.log('Synthetic live Worker smoke passed; ephemeral keys and database discarded.');
} finally { await mf.dispose(); }


