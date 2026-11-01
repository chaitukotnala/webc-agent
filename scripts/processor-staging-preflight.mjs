// Offline only: no provider SDK, child process, environment/credential read, or network call.
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const root=new URL('../',import.meta.url);
const controls={"authenticatedInvocation":true,"publicIamMembers":false,"staticServiceAccountKeys":false,"publicR2":false,"cron":false,"metaPublishing":false,"mediaEgress":false,"trustedEvidence":false,"publishEligible":false,"automaticQuotaRelease":false};
const topology={"worker":"existing-staging-worker","database":"existing-staging-d1","media":"existing-private-staging-r2","broker":"iam-protected-host-adapter-required","decoder":"separate-credential-free-sandbox-required"};
const limits={"requestBytes":2000000,"outputBytes":2000000,"transportDeadlineMs":10000,"leaseMs":60000,"maxAttempts":3,"plannedMaxInstances":1,"plannedMinInstances":0,"plannedConcurrency":1};
const secrets={"grantKey":"STAGING_PROCESSOR_GRANT_KEY","grantKeyId":"STAGING_PROCESSOR_GRANT_KEY_ID","subjectIssuer":"APPROVED_EXTERNAL_SUBJECT_TOKEN_ISSUER"};
const gates={"linuxIsolation":"pending","cloudIam":"pending","sharedReplay":"pending","allWriterQuiescence":"pending","independentQa":"deferred-by-owner","hostingAdapter":"pending","ownerActivationApproval":"not-granted"};
export const migrationPins=[{"file":"0023_raw_media_processing.sql","sha256Lf":"da9f15ea1fad5248a53cbe4b012220d62962ce473ad44154a72d9dc77f341582"},{"file":"0024_processor_replay.sql","sha256Lf":"697b3dcda6ac5d2ecc1ab4ae0e9e2c75e3e675c7a7dfe02794f71f0be6ba9714"}];
const cloudPatterns={
 projectId:/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/,projectNumber:/^[0-9]+$/,region:/^[a-z]+-[a-z]+[0-9]$/,
 providerAudience:/^\/\/iam.googleapis.com\/projects\/[0-9]+\/locations\/global\/workloadIdentityPools\/[a-z0-9-]+\/providers\/[a-z0-9-]+$/,
 serviceAccount:/^[a-z0-9-]+@[a-z0-9-]+\.iam\.gserviceaccount\.com$/,serviceAccountSubject:/^[0-9]{1,32}$/,
 serviceOrigin:/^https:\/\/[a-z0-9-]+\.a\.run\.app$/,
 brokerImageDigest:/^[a-z0-9./:_-]+@sha256:[a-f0-9]{64}$/,decoderImageDigest:/^[a-z0-9./:_-]+@sha256:[a-f0-9]{64}$/
};
export function validatePlan(plan){
 try{
  assert.deepEqual(Object.keys(plan).sort(),['kind','schemaVersion','environment','activationEnabled','controls','topology','cloud','limits','secretReferences','gates','migrations'].sort());
  assert.equal(plan.kind,'webc-processor-staging-preparation');assert.equal(plan.schemaVersion,1);
  assert.equal(plan.environment,'staging');assert.equal(plan.activationEnabled,false);
  for(const [name,expected] of Object.entries({controls,topology,limits,secretReferences:secrets,gates,migrations:migrationPins}))assert.deepEqual(plan[name],expected);
  assert.deepEqual(Object.keys(plan.cloud).sort(),Object.keys(cloudPatterns).sort());
  for(const [key,pattern] of Object.entries(cloudPatterns))assert.ok(plan.cloud[key]===null||(typeof plan.cloud[key]==='string'&&pattern.test(plan.cloud[key])));
  if(plan.cloud.projectNumber&&plan.cloud.providerAudience)assert.ok(plan.cloud.providerAudience.startsWith('//iam.googleapis.com/projects/'+plan.cloud.projectNumber+'/'));
  return {preparationValid:true,activationReady:false,remoteState:'not-inspected',pendingGates:Object.keys(gates)};
 }catch{throw new Error('Processor preparation rejected');}
}
export function verifyMigrations(sources){
 try{
  assert.deepEqual(Object.keys(sources).sort(),migrationPins.map(x=>x.file).sort());
  for(const pin of migrationPins){
   assert.equal(typeof sources[pin.file],'string');
   const hash=createHash('sha256').update(sources[pin.file].replaceAll('\r\n','\n')).digest('hex');
   assert.equal(hash,pin.sha256Lf);
  }
  return migrationPins.map(({file})=>file);
 }catch{throw new Error('Processor migration preflight rejected');}
}
export async function preflight(args=[]){
 if(args.length)throw new Error('Processor preflight accepts no arguments');
 // Fixed tracked paths only. Never accept owner config, .env, arbitrary input paths or credentials.
 const plan=JSON.parse(await readFile(new URL('infra/processor/staging-prep.json',root),'utf8'));
 const result=validatePlan(plan),sources={};
 for(const {file} of migrationPins)sources[file]=await readFile(new URL('migrations/'+file,root),'utf8');
 return {...result,migrations:verifyMigrations(sources),scope:'offline-source-validation-only'};
}
if(process.argv[1]&&pathToFileURL(fileURLToPath(pathToFileURL(process.argv[1]))).href===import.meta.url){
 try{console.log(JSON.stringify(await preflight(process.argv.slice(2)),null,2));}
 catch{console.error('Processor preparation preflight failed; no remote action performed.');process.exitCode=1;}
}
