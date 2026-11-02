# PRINT ONLY. No command execution, credentials, network or filesystem writes.
# Copy ONE displayed command into the owner shell only after the runbook gate is met.
param([string]$Step='list')
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
$steps=[ordered]@{}
$steps['01-project']=@'
gcloud projects describe $projectId --format="value(projectNumber)"
'@
$steps['02-pool']=@'
gcloud iam workload-identity-pools create $pool --project $projectId --location global --display-name "WebC staging"
'@
$steps['03-provider']=@'
gcloud iam workload-identity-pools providers create-oidc $provider --project $projectId --location global --workload-identity-pool $pool --issuer-uri $issuerUri --jwk-json-path "$keyDir/provider-jwks.json" --attribute-mapping "google.subject=assertion.sub,attribute.env=assertion.env" --attribute-condition "assertion.sub == '$subject' && assertion.env == 'staging'"
'@
$steps['04-invoker']=@'
gcloud iam service-accounts create webc-processor-invoker --project $projectId
'@
$steps['05-runtime']=@'
gcloud iam service-accounts create webc-processor-runtime --project $projectId
'@
$steps['06-id-token-role']=@'
gcloud iam service-accounts add-iam-policy-binding $invokerEmail --project $projectId --role roles/iam.serviceAccountOpenIdTokenCreator --member $principal
'@
$steps['07-invoker-id']=@'
gcloud iam service-accounts describe $invokerEmail --project $projectId --format="value(uniqueId)"
'@
$steps['08-channel-secret']=@'
gcloud secrets create webc-processor-channel --project $projectId --replication-policy user-managed --locations asia-south1 --data-file "$keyDir/channel.bin"
'@
$steps['09-config-secret']=@'
gcloud secrets create webc-processor-config --project $projectId --replication-policy user-managed --locations asia-south1 --data-file "$ownerDir/gateway-config.json"
'@
$steps['10-channel-access']=@'
gcloud secrets add-iam-policy-binding webc-processor-channel --project $projectId --role roles/secretmanager.secretAccessor --member "serviceAccount:$runtimeEmail"
'@
$steps['11-config-access']=@'
gcloud secrets add-iam-policy-binding webc-processor-config --project $projectId --role roles/secretmanager.secretAccessor --member "serviceAccount:$runtimeEmail"
'@
$steps['12-run-validate']=@'
gcloud run services replace "$ownerDir/cloud-run.yaml" --project $projectId --region asia-south1 --dry-run
'@
$steps['13-run-deploy']=@'
gcloud run services replace "$ownerDir/cloud-run.yaml" --project $projectId --region asia-south1
'@
$steps['14-invoker-binding']=@'
gcloud run services add-iam-policy-binding $service --project $projectId --region asia-south1 --member "serviceAccount:$invokerEmail" --role roles/run.invoker
'@
$steps['15-run-inventory']=@'
gcloud run services describe $service --project $projectId --region asia-south1 --format=json
'@
$steps['16-run-policy']=@'
gcloud run services get-iam-policy $service --project $projectId --region asia-south1 --format=json
'@
$steps['17-issuer-deploy']=@'
node node_modules/wrangler/bin/wrangler.js deploy --config "$ownerDir/issuer.json"
'@
$steps['18-issuer-secret']=@'
node node_modules/wrangler/bin/wrangler.js secret bulk "$keyDir/issuer-worker-secrets.json" --config "$ownerDir/issuer.json"
'@
$steps['19-authority-deploy']=@'
node node_modules/wrangler/bin/wrangler.js deploy --config "$ownerDir/authority.json"
'@
$steps['20-authority-secrets']=@'
node node_modules/wrangler/bin/wrangler.js secret bulk "$keyDir/processor-worker-secrets.json" --config "$ownerDir/authority.json"
'@
$steps['21-main-secrets']=@'
node node_modules/wrangler/bin/wrangler.js secret bulk "$keyDir/processor-worker-secrets.json" --config "$ownerDir/main.json"
'@
$steps['22-main-deploy']=@'
node node_modules/wrangler/bin/wrangler.js deploy --config "$ownerDir/main.json"
'@
$steps['23-d1-inventory']=@'
node node_modules/wrangler/bin/wrangler.js d1 migrations list webc-agent-staging --remote --config "$ownerDir/authority.json"
'@
$steps['24-d1-bookmark']=@'
node node_modules/wrangler/bin/wrangler.js d1 time-travel info webc-agent-staging --config "$ownerDir/authority.json"
'@
$steps['25-d1-apply']=@'
node node_modules/wrangler/bin/wrangler.js d1 migrations apply webc-agent-staging --remote --config "$ownerDir/authority.json"
'@
$steps['R1-revoke-invoke']=@'
gcloud run services remove-iam-policy-binding $service --project $projectId --region asia-south1 --member "serviceAccount:$invokerEmail" --role roles/run.invoker
'@
$steps['R2-disable-main']=@'
node node_modules/wrangler/bin/wrangler.js deploy --config "$ownerDir/main.disabled.json"
'@
$steps['R3-disable-issuer']=@'
node node_modules/wrangler/bin/wrangler.js deploy --config "$ownerDir/issuer.disabled.json"
'@
$steps['R4-disable-authority']=@'
node node_modules/wrangler/bin/wrangler.js deploy --config "$ownerDir/authority.disabled.json"
'@
$steps['R5-traffic']=@'
gcloud run services update-traffic $service --project $projectId --region asia-south1 --to-revisions "$previousRevision=100" --clear-tags
'@
$steps['R6-disable-provider']=@'
gcloud iam workload-identity-pools providers update-oidc $provider --project $projectId --location global --workload-identity-pool $pool --disabled
'@
if($Step -eq 'list'){ $steps.Keys; exit 0 }
if(-not $steps.Contains($Step)){throw 'Unknown step; no action performed'}
Write-Output $steps[$Step]
