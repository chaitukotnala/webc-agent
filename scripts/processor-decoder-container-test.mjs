// Synthetic keys/bytes stay in memory. Local Docker only, no cloud or Meta calls.
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {generateKeyPair,exportJWK,SignJWT} from 'jose';
import {createHash,randomUUID} from 'node:crypto';
const label=process.argv[2];
if(process.argv.length>3||(label!==undefined&&!/^[a-z][a-z0-9-]{0,31}$/.test(label)))throw Error('Invalid evidence label');
const evidence=label?'work/m3-final/container-'+label:'work/m3-f10';
if(label)await mkdir(evidence); // exclusive output; preserve previous acceptance evidence

const image=(await readFile('work/m3-f10/decoder-image-id.txt','utf8')).replace(/^\uFEFF/,'').replaceAll('\0','').trim();
// PowerShell5 writes UTF16; fall back to decoding the file explicitly.
const rawId=await readFile('work/m3-f10/decoder-image-id.txt');const id=rawId[0]===255?rawId.toString('utf16le').replace(/^\uFEFF/,'').trim():image;
assert.match(id,/^sha256:[a-f0-9]{64}$/);
const origin='https://decoder-test.a.run.app',subject='123456',email='gateway@test-project.iam.gserviceaccount.com';
const pair=await generateKeyPair('RS256'),jwk={...await exportJWK(pair.publicKey),kid:'fixture',alg:'RS256'};
const token=async(patch={})=>new SignJWT({iss:'https://accounts.google.com',aud:origin,sub:subject,email,email_verified:true,iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+600,...patch}).setProtectedHeader({alg:'RS256',kid:'fixture'}).sign(pair.privateKey);
const config={environment:'staging',enabled:true,isolationAccepted:true,audience:origin,callerSubject:subject,callerEmail:email,artifactDigest:id,publicKeys:{keys:[jwk]},publicKeysNotAfter:Date.now()+600000};
const docker=(args)=>{const result=spawnSync('docker',args,{encoding:'utf8',windowsHide:true,timeout:10000,maxBuffer:4_100_000});if(result.status!==0)throw Error('Local Docker operation failed');return result.stdout.trim();};
const active=[];let checks=0;const pass=name=>{checks++;console.log('PASS '+name);};
const client=`import base64,http.client,json,sys
p=json.load(sys.stdin);c=http.client.HTTPConnection('127.0.0.1',8080,timeout=9)
try:
 c.request(p.get('method','POST'),p.get('path','/v1/jpeg/normalize'),base64.b64decode(p.get('body','')),p['headers']);r=c.getresponse();body=r.read(2004101);print(json.dumps({'status':r.status,'headers':dict(r.getheaders()),'body':base64.b64encode(body).decode()}))
except Exception:print(json.dumps({'transportFailed':True}))
finally:c.close()`;
const execRequest=(cid,payload)=>new Promise((resolve,reject)=>{const child=spawn('docker',['exec','-i',cid,'python','-B','-c',client],{windowsHide:true,stdio:['pipe','pipe','pipe']});const chunks=[];const errors=[];child.stderr.on('data',b=>errors.push(b));let size=0;const timer=setTimeout(()=>{child.kill();reject(Error('Client deadline'));},12000);child.stdout.on('data',b=>{size+=b.length;if(size>3_000_000){child.kill();reject(Error('Client bound'));}else chunks.push(b);});child.on('error',()=>{clearTimeout(timer);reject(Error('Client unavailable'));});child.on('close',code=>{clearTimeout(timer);if(code!==0){writeFile(evidence+'/client-error.log',Buffer.concat(errors));reject(Error('Client unavailable'));}else{try{resolve(JSON.parse(Buffer.concat(chunks).toString()));}catch{reject(Error('Client response rejected'));}}});child.stdin.on('error',()=>{});child.stdin.end(JSON.stringify(payload));});
const start=(enabled)=>{const name='webc-f10-decoder-'+randomUUID().replaceAll('-','');const args=['create','--pull=never','--name',name,'--network=none','--read-only','--user=65532:65532','--cap-drop=ALL','--security-opt=no-new-privileges','--pids-limit=16','--memory=512m','--memory-swap=512m','--cpus=1','--ulimit=nofile=64:64','--tmpfs=/tmp:rw,noexec,nosuid,nodev,size=16m'];if(enabled)args.push('--env','DECODER_PUBLIC_CONFIG='+JSON.stringify(config));args.push(id);const cid=docker(args);active.push({cid,name});docker(['start',cid]);return cid;};
try{
 const cid=start(true),bearer=await token();const headers={authorization:'Bearer '+bearer,'content-type':'image/jpeg','x-webc-decode-request':randomUUID(),'x-webc-decode-deadline':String(Date.now()+6000)};
 let ready;for(let n=0;n<20;n++){ready=await execRequest(cid,{method:'GET',path:'/readyz',headers:{authorization:'Bearer '+bearer}});if(!ready.transportFailed)break;await new Promise(r=>setTimeout(r,100));}
 assert.equal(ready.status,204);assert.equal(ready.headers['x-webc-decoder-artifact'],id);pass('authenticated readiness on exact bounded Linux service');
 for(const patch of [{},{aud:'wrong'},{sub:'other'}]){const r=await execRequest(cid,{method:'GET',path:'/readyz',headers:Object.keys(patch).length?{authorization:'Bearer '+await token(patch)}:{}});assert.equal(r.status,401);}pass('missing/wrong-audience/wrong-identity Google-shaped tokens denied');
 for(const name of ['baseline','progressive','orientation-6','linear-rgb']){
  const source=await readFile('tests/fixtures/jpeg/'+name+'.jpg');const r=await execRequest(cid,{headers:{...headers,'x-webc-decode-request':randomUUID(),'x-webc-decode-deadline':String(Date.now()+6000)},body:source.toString('base64')});assert.equal(r.status,200);const frame=Buffer.from(r.body,'base64'),size=frame.readUInt32BE(),receipt=JSON.parse(frame.subarray(4,4+size).toString()),output=frame.subarray(4+size);assert.equal(receipt.sourceHash,createHash('sha256').update(source).digest('hex'));assert.equal(receipt.outputHash,createHash('sha256').update(output).digest('hex'));assert.equal(receipt.assurance,'unaccepted');assert.equal(receipt.publishEligible,false);assert.equal(receipt.artifactDigest,id);pass('actual authenticated JPEG '+name);
 }
 const source=await readFile('tests/fixtures/jpeg/baseline.jpg');const dim=Buffer.from(source);const at=dim.indexOf(Buffer.from([255,192]));dim.fill(255,at+5,at+9);
 for(const bytes of [Buffer.from('not jpeg'),source.subarray(0,100),Buffer.from(source.toString('binary').replace('acsp','BAD!'),'binary'),dim,Buffer.concat([source,Buffer.from('GPS-SYNTHETIC')])]){const r=await execRequest(cid,{headers:{...headers,'x-webc-decode-request':randomUUID(),'x-webc-decode-deadline':String(Date.now()+6000)},body:bytes.toString('base64')});assert.ok(r.transportFailed||r.status>=400);}pass('native malformed JPEG/ICC/dimension/appended corpus rejected');
 const oversized=await execRequest(cid,{headers:{...headers,'x-webc-decode-request':randomUUID(),'x-webc-decode-deadline':String(Date.now()+6000)},body:Buffer.alloc(2_000_001).toString('base64')});assert.ok(oversized.transportFailed||oversized.status>=400);pass('HTTP input bound rejects oversize');
 const req={headers:{...headers,'x-webc-decode-request':randomUUID(),'x-webc-decode-deadline':String(Date.now()+6000)},body:source.toString('base64')};assert.equal((await execRequest(cid,req)).status,200);assert.equal((await execRequest(cid,req)).status,409);pass('exact decoder request nonce replay rejected');
 // Observe an actual native child before closing the client socket; CLI exit alone is not cancellation.
 const largeCode="import base64,io;from PIL import Image,ImageCms;out=io.BytesIO();Image.new('RGB',(4096,2048),'gray').save(out,'JPEG',icc_profile=ImageCms.ImageCmsProfile(ImageCms.createProfile('sRGB')).tobytes());print(base64.b64encode(out.getvalue()).decode())";
 const large=docker(['exec',cid,'python','-B','-c',largeCode]);
 const cancelCode=`import base64,http.client,json,sys
p=json.loads(sys.stdin.readline());c=http.client.HTTPConnection('127.0.0.1',8080,timeout=9);c.request('POST','/v1/jpeg/normalize',base64.b64decode(p['body']),p['headers']);print('REQUEST_SENT',flush=True);sys.stdin.readline();c.close()`;
 const cancellation=spawn('docker',['exec','-i',cid,'python','-B','-u','-c',cancelCode],{windowsHide:true,stdio:['pipe','pipe','ignore']});
 cancellation.stdin.on('error',()=>{});const sent=new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Client start unconfirmed')),3000);cancellation.stdout.once('data',()=>{clearTimeout(timer);resolve();});cancellation.once('error',reject);});
 cancellation.stdin.write(JSON.stringify({body:large,headers:{...headers,'x-webc-decode-request':randomUUID(),'x-webc-decode-deadline':String(Date.now()+6000)}})+'\n');
 await sent;let observed=false;
 try{for(let n=0;n<30;n++){if(docker(['top',cid,'-eo','pid,ppid,args']).includes('/opt/decoder/decoder.py')){observed=true;break;}await new Promise(r=>setTimeout(r,20));}}
 finally{cancellation.stdin.end('cancel\n');}
 assert.equal(observed,true,'Native child startup was not proven');
 await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Cancellation client survived')),3000);cancellation.once('close',code=>{clearTimeout(timer);code===0?resolve():reject(Error('Cancellation client failed'));});});
 let stopped=false;for(let n=0;n<40;n++){const top=docker(['top',cid,'-eo','pid,ppid,args']);if(!top.includes('/opt/decoder/decoder.py')&&!top.includes('/opt/decoder/worker.py')){stopped=true;break;}await new Promise(r=>setTimeout(r,25));}
 assert.equal(stopped,true,'Native parser survived client cancellation');pass('observed native process group stops after real client socket cancellation');
 const disabled=start(false);let off;for(let n=0;n<20;n++){off=await execRequest(disabled,{method:'GET',path:'/readyz',headers:{authorization:'Bearer '+bearer}});if(!off.transportFailed)break;await new Promise(r=>setTimeout(r,100));}assert.notEqual(off.status,204);pass('same immutable image stays disabled without explicit synthetic public config');
 const logs=docker(['logs',cid]);assert.ok(!logs.includes(bearer)&&!logs.includes('SYNTHETIC-ARTIST')&&!logs.includes('ICC_PROFILE'));pass('logs contain no bearer or synthetic source metadata');
 await writeFile(evidence+'/container-results.json',JSON.stringify({image:id,checks,passed:checks,cloudAccepted:false,syntheticGoogleIdentity:true},null,2));
 console.log('F10 local service container: '+checks+'/'+checks+' PASS');
}catch(error){for(const {cid} of active){try{await writeFile(evidence+'/failed-service-start.log',docker(['logs',cid]));}catch{}}throw error;}finally{for(const {cid,name} of active){docker(['rm','--force',cid]);assert.equal(docker(['container','ls','--all','--filter','name=^/'+name+'$','--format','{{.ID}}']),'');}}
