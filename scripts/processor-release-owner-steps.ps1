# F11 PRINT ONLY: fixed staging read-only inventory commands. No command is executed.
param([string]$Step='list')
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
$steps=[ordered]@{}
$steps['project']='gcloud projects describe aiwebc-processor-staging --format="value(projectNumber,lifecycleState)"'
$steps['pool']='gcloud iam workload-identity-pools describe webc-staging-pool --location global --project aiwebc-processor-staging --format="json(name,state,disabled)"'
$steps['provider']='gcloud iam workload-identity-pools providers describe cf-worker-issuer --workload-identity-pool webc-staging-pool --location global --project aiwebc-processor-staging --format="json(name,state,disabled,oidc.issuerUri,oidc.allowedAudiences,attributeMapping,attributeCondition)"'
$steps['invoker']='gcloud iam service-accounts describe webc-processor-invoker@aiwebc-processor-staging.iam.gserviceaccount.com --project aiwebc-processor-staging --format="json(email,uniqueId,disabled)"'
$steps['runtime']='gcloud iam service-accounts describe webc-processor-runtime@aiwebc-processor-staging.iam.gserviceaccount.com --project aiwebc-processor-staging --format="json(email,uniqueId,disabled)"'
$steps['invoker-policy']='gcloud iam service-accounts get-iam-policy webc-processor-invoker@aiwebc-processor-staging.iam.gserviceaccount.com --project aiwebc-processor-staging --format="json(bindings,etag)"'
$steps['project-policy']='gcloud projects get-iam-policy aiwebc-processor-staging --format="json(bindings,etag)"'
$steps['registry']='gcloud artifacts repositories describe webc-processor-staging --location asia-south1 --project aiwebc-processor-staging --format="json(name,format,mode,cleanupPolicies,cleanupPolicyDryRun)"'
$steps['run-list']='gcloud run services list --platform managed --region asia-south1 --project aiwebc-processor-staging --format="table(metadata.name,status.url)"'
$steps['gateway-policy']='gcloud run services get-iam-policy webc-processor-staging --region asia-south1 --project aiwebc-processor-staging --format="json(bindings,etag)"'
$steps['decoder-policy']='gcloud run services get-iam-policy webc-decoder-staging --region asia-south1 --project aiwebc-processor-staging --format="json(bindings,etag)"'
$steps['gateway-status']='gcloud run services describe webc-processor-staging --region asia-south1 --project aiwebc-processor-staging --format="json(metadata.name,status.url,status.latestReadyRevisionName,status.traffic)"'
$steps['decoder-status']='gcloud run services describe webc-decoder-staging --region asia-south1 --project aiwebc-processor-staging --format="json(metadata.name,status.url,status.latestReadyRevisionName,status.traffic)"'
$steps['firewall']='gcloud compute firewall-rules list --project aiwebc-processor-staging --format="json(name,network,direction,priority,disabled,allowed,denied,destinationRanges,targetTags)"'
$steps['networks']='gcloud compute networks list --project aiwebc-processor-staging --format="json(name,autoCreateSubnetworks,routingConfig)"'
$steps['subnets']='gcloud compute networks subnets list --regions asia-south1 --project aiwebc-processor-staging --format="json(name,network,region,ipCidrRange,privateIpGoogleAccess,stackType)"'
$steps['d1-pending']='node node_modules/wrangler/bin/wrangler.js d1 migrations list webc-agent-staging --remote --config "$ownerDir/authority.json"'
$steps['d1-bookmark']='node node_modules/wrangler/bin/wrangler.js d1 time-travel info webc-agent-staging --config "$ownerDir/authority.json"'
if($Step -eq 'list'){$steps.Keys|ForEach-Object{Write-Output $_};exit 0}
if(-not $steps.Contains($Step)){throw 'Unknown read-only inventory step'}
Write-Output $steps[$Step]
