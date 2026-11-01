import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {validatePlan,verifyMigrations,preflight,migrationPins} from '../scripts/processor-staging-preflight.mjs';
const plan=JSON.parse(await readFile(new URL('../infra/processor/staging-prep.json',import.meta.url),'utf8'));
test('F9 offline plan validates but can never declare activation ready',async()=>{
 const result=await preflight();assert.equal(result.preparationValid,true);assert.equal(result.activationReady,false);
 assert.equal(result.remoteState,'not-inspected');assert.equal(result.pendingGates.length,7);
});
test('F9 rejects enabled safety flags, environment changes, unknown fields and fake acceptance',()=>{
 for(const mutation of [
  p=>p.activationEnabled=true,p=>p.environment='production',p=>p.credentials='synthetic-secret',
  p=>p.gates.independentQa='accepted',p=>p.cloud.serviceOrigin='http://localhost',p=>p.limits.maxAttempts=4,
  p=>p.secretReferences.grantKey='synthetic-secret-value',p=>p.migrations.reverse(),
  ...Object.keys(plan.controls).map(k=>p=>p.controls[k]=!p.controls[k])
 ]){
  const copy=structuredClone(plan);mutation(copy);assert.throws(()=>validatePlan(copy),/^Error: Processor preparation rejected$/);
 }
});
test('F9 valid selections remain inert and inconsistent WIF project is rejected',()=>{
 const copy=structuredClone(plan);copy.cloud.projectNumber='123';copy.cloud.providerAudience='//iam.googleapis.com/projects/123/locations/global/workloadIdentityPools/staging/providers/issuer';
 assert.equal(validatePlan(copy).activationReady,false);
 copy.cloud.projectNumber='456';assert.throws(()=>validatePlan(copy));
});
test('F9 rejects command-line activation or arbitrary credential paths before any file access',async()=>{
 for(const args of [['--deploy'],['--remote'],['--owner-config','secret.env']])await assert.rejects(preflight(args));
});
test('F9 migration pins accept CRLF only normalization and reject drift/missing/replaced SQL',async()=>{
 const sources={};for(const {file} of migrationPins)sources[file]=await readFile(new URL('../migrations/'+file,import.meta.url),'utf8');
 assert.equal(verifyMigrations(sources).length,2);
 const crlf=Object.fromEntries(Object.entries(sources).map(([k,v])=>[k,v.replaceAll('\r\n','\n').replaceAll('\n','\r\n')]));
 assert.equal(verifyMigrations(crlf).length,2);
 for(const value of [{}, {...sources,extra:'sql'}, {...sources,[migrationPins[0].file]:'DROP TABLE users;'}])assert.throws(()=>verifyMigrations(value));
});
