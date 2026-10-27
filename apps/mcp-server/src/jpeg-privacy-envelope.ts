/** Defense in depth, not entropy decoding or color conversion. Reject metadata even between progressive scans. */
export function assertPrivateJpegEnvelope(bytes:Uint8Array):void{
 const invalid=()=>{throw new Error('JPEG privacy envelope rejected');};
 if(bytes.length<4||bytes.length>2000000||bytes[0]!==255||bytes[1]!==216)invalid();
 let at=2,scan=false,segments=0;
 while(at<bytes.length){
  if(scan&&bytes[at]!==255){at++;continue;}
  if(bytes[at++]!==255)invalid();while(bytes[at]===255)at++;const marker=bytes[at++];
  if(marker===0&&scan||marker!==undefined&&marker>=208&&marker<=215&&scan)continue;
  if(marker===217){if(at!==bytes.length)invalid();return;}
  if(marker===undefined||++segments>4096||![192,194,196,219,221,218,224].includes(marker))invalid();
  if(at+2>bytes.length)invalid();const size=bytes[at]!*256+bytes[at+1]!;if(size<2||at+size>bytes.length)invalid();
  if(marker===224&&(size!==16||String.fromCharCode(...bytes.subarray(at+2,at+7))!=='JFIF\0'||bytes[at+14]!==0||bytes[at+15]!==0))invalid();
  at+=size;scan=marker===218;
 }
 invalid();
}
