import {chromium} from '@playwright/test';
import {readFile,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const browser=await chromium.launch({headless:true});
try{
  const page=await browser.newPage();let outbound=0;
  await page.route('**/*',route=>{outbound++;return route.abort();});
  const cases=['baseline','progressive','orientation-6','linear-rgb','progressive-metadata'];const results=[];
  for(const name of cases){
    const bytes=await readFile(`work/m3-final-five/${name}-stripped.jpg`);
    const shape=await page.evaluate(async b64=>{
      const bytes=Uint8Array.from(atob(b64),c=>c.charCodeAt(0));const image=await createImageBitmap(new Blob([bytes],{type:'image/jpeg'}));
      const result={width:image.width,height:image.height};image.close();return result;
    },bytes.toString('base64'));
    assert.deepEqual(shape,{width:640,height:480});results.push({name,...shape,decoded:true});
  }
  const candidate=await readFile('work/m3-final-five/candidate.jpg');
  const shape=await page.evaluate(async b64=>{const image=await createImageBitmap(new Blob([Uint8Array.from(atob(b64),c=>c.charCodeAt(0))],{type:'image/jpeg'}));
    const size={width:image.width,height:image.height};image.close();return size;},candidate.toString('base64'));
  assert.deepEqual(shape,{width:640,height:480});results.push({name:'processed-candidate',...shape,decoded:true});assert.equal(outbound,0);
  const report={browser:browser.version(),results,outboundRequests:outbound,scope:'Independent Chromium re-decode; not production processor trust acceptance'};
  await writeFile('work/m3-final-five/browser-decode.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
}finally{await browser.close();}
