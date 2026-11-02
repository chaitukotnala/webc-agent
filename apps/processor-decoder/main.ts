import {spawnSync} from 'node:child_process';
import {statfsSync} from 'node:fs';
import {readFile} from 'node:fs/promises';
import {decoderConfig} from './config.ts';
import {createDecoderService} from './service.ts';
import {nativeDecoder} from './native.ts';
import {googleCallerVerifier} from '../processor-gateway/google-identity.ts';
import {processorHttpServer} from '../processor-gateway/http-server.ts';
async function start(){
 const publicConfig=process.env.DECODER_PUBLIC_CONFIG;if(publicConfig&&publicConfig.length>32768)throw Error();
 const value=JSON.parse(publicConfig??await readFile('/var/run/decoder/config.json','utf8'));
 if(process.env.DECODER_ARTIFACT_DIGEST)value.artifactDigest=process.env.DECODER_ARTIFACT_DIGEST;
 const config=decoderConfig(value);
 const health=process.platform==='linux'?spawnSync('/usr/local/bin/python',['-B','/opt/decoder/health.py'],{timeout:2000,maxBuffer:1024,env:{PATH:'/usr/local/bin:/usr/bin',PYTHONDONTWRITEBYTECODE:'1'}}):undefined;
 const scratch=statfsSync('/tmp');const nativeReady=health?.status===0&&scratch.blocks*scratch.bsize<=16*1024*1024;
 const ready=()=>nativeReady&&config.enabled&&config.isolationAccepted&&config.publicKeys.keys.length>0&&config.publicKeysNotAfter>Date.now()&&config.publicKeysNotAfter<=Date.now()+86_400_000;
 const verify=googleCallerVerifier({audience:config.audience,subject:config.callerSubject,email:config.callerEmail},async()=>{if(!ready())throw Error();return config.publicKeys;});
 const service=createDecoderService('staging',{verifyCaller:verify,enabled:()=>config.enabled,ready,artifactDigest:config.artifactDigest,decoder:nativeDecoder()});
 const server=processorHttpServer(service);const port=Number(process.env.PORT??8080);if(!Number.isInteger(port)||port<1||port>65535)throw Error();await server.listen(port);
 for(const event of ['SIGTERM','SIGINT'] as const)process.once(event,()=>{void server.close();});
}
start().catch(()=>{console.error('Decoder startup rejected');process.exitCode=1;});
