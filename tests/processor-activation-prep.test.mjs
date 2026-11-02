import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {main,runCanary} from '../scripts/processor-staging-canary.mjs';
test('F9D default is offline; unknown execution arguments rejected',async()=>{
 const plan=await main([]);assert.equal(plan.activationReady,false);assert.equal(plan.checks.length,13);
 for(const args of [['--deploy'],['--execute-candidate','extra']])await assert.rejects(main(args));
});
test('F9D disabled canary requires listing off and explicit processing denial',async()=>{
 let calls=0;const r=await runCanary({origin:'https://staging.example.test',org:'org1',token:'synthetic',mode:'disabled'},async(url,init)=>{
 calls++;if(calls===1){assert.ok(url.endsWith('/media'));assert.equal(init.method,'GET');return Response.json({processingEnabled:false});}
 assert.ok(url.endsWith('/process'));return new Response(null,{status:503});});
 assert.equal(calls,2);assert.equal(r.cloudAcceptance,false);
 await assert.rejects(runCanary({origin:'https://aiwebc.in',org:'org1',token:'synthetic',mode:'candidate'}));
});
test('F9D candidate cannot accept promoted evidence or redirects/errors',async()=>{
 for(const bad of [true,false]){let calls=0;await assert.rejects(runCanary({origin:'https://staging.example.test',org:'org1',token:'synthetic',mode:'candidate'},async()=>{
 calls++;return Response.json(calls===1?{processingEnabled:true}:calls===2?{intent:{id:'i'}}:calls===3?{job:{id:'j'}}:{assurance:bad?'accepted':'unaccepted',publishEligible:true});}));}
});
test('F9D manifest is capped, IAM protected and excludes grant mount; owner catalog never executes text',async()=>{
 const yaml=await readFile('infra/processor/cloud-run.activation.example.yaml','utf8');
 for(const text of ['asia-south1','containerConcurrency: 1','memory: 512Mi',"minScale: '0'","maxScale: '1'","invoker-iam-disabled: 'false'",'ingress: all'])assert.ok(yaml.includes(text));
 assert.ok(!yaml.includes('mountPath: /var/run/secrets/processor-grant'));
 const ps=await readFile('scripts/processor-owner-steps.ps1','utf8');assert.ok(ps.includes('Write-Output $steps[$Step]'));
 assert.ok(!/Invoke-Expression|Start-Process|& \$/.test(ps));
});

test('F9D candidate checks immutable identity without declaring cloud acceptance',async()=>{
 let calls=0;const candidate={assurance:'unaccepted',publishEligible:false,rawAsset:null,derivative:{id:'d',publishEligible:false}};
 const replies=[{processingEnabled:true},{intent:{id:'i'}},{job:{id:'j'}},candidate,candidate,{recovery:{quiescenceProven:false},rawQuotaHeld:true}];
 const result=await runCanary({origin:'https://staging.example.test',org:'org1',token:'synthetic',mode:'candidate'},async()=>Response.json(replies[calls++]));
 assert.equal(calls,6);assert.equal(result.derivativeId,'d');assert.equal(result.cloudAcceptance,false);
});

test('F9D relocated templates use absolute paths and force disabled flags',async()=>{
 const {relocate}=await import('../scripts/processor-owner-config.mjs');
 const {isAbsolute}=await import('node:path');
 const c=relocate({name:'webc-agent-staging',main:'../../apps/mcp-server/src/index.ts',vars:{APP_ENV:'staging',TRUSTED_MEDIA_PROCESSING_ENABLED:'true'},d1_databases:[{migrations_dir:'../../migrations'}],assets:{directory:'old'}},'infra/cloudflare/wrangler.staging.json');
 assert.throws(()=>relocate({...c,vars:{APP_ENV:'production'}},'infra/cloudflare/wrangler.staging.json'));
 assert.equal(c.vars.TRUSTED_MEDIA_PROCESSING_ENABLED,'false');assert.ok(isAbsolute(c.main));assert.ok(isAbsolute(c.d1_databases[0].migrations_dir));assert.ok(isAbsolute(c.assets.directory));
});
