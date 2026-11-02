// Read-only reconciliation of local build/SBOM evidence. Never updates dependencies or scanner findings.
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const json=async p=>JSON.parse(await readFile(p,'utf8'));
const sha=b=>createHash('sha256').update(b).digest('hex');
const images=[
 {component:'decoder',sbom:'work/m3-f10/decoder-final.spdx.json',imageId:'work/m3-f10/decoder-image-id.txt'},
 {component:'gateway',sbom:'work/m3-f10/gateway-final.spdx.json',imageId:'work/m3-f10/gateway-image-id.txt'}
];
const findings=[];
for(const image of images){
 const sbom=await json(image.sbom),imageId=(await readFile(image.imageId,'utf8')).replace(/^\uFEFF/,'').trim();
 if(!/^sha256:[a-f0-9]{64}$/.test(imageId)||!Array.isArray(sbom.packages))throw Error('Final image SBOM evidence rejected');
 for(const item of sbom.packages.filter(p=>!p.licenseDeclared||p.licenseDeclared==='NOASSERTION')){
  const libXau=item.name==='libXau'&&image.component==='decoder';
  const evidence=libXau?[{path:'infra/processor/licenses/libXau-1.0.9-COPYING.txt',
   sha256:sha(await readFile('infra/processor/licenses/libXau-1.0.9-COPYING.txt'))}]:[];
  findings.push({component:image.component,imageId,spdxId:item.SPDXID,name:item.name,version:item.versionInfo,
   scannerDeclaredLicense:item.licenseDeclared??null,
   disposition:item.SPDXID==='SPDXRef-DocumentRoot'?'AGGREGATE_IMAGE_HAS_MULTIPLE_COMPONENT_LICENSES':libXau?'NOTICE_INCLUDED_BINARY_PROVENANCE_PENDING':'UNRESOLVED_SCANNER_LICENSE',
   evidence,licenseConclusionAccepted:false,
   action:item.SPDXID==='SPDXRef-DocumentRoot'?'Retain per-component attribution; do not invent one license for the whole image.':
    libXau?'Include the upstream libXau 1.0.9 COPYING notice; independently confirm the bundled binary provenance/version and applicable obligations.':
    'Reconcile exact component provenance, license text and distribution obligations; no scanner warning suppressed.'});
 }
}
await writeFile('work/m3-f10/f8-license-dispositions.json',JSON.stringify({schema:2,images:images.map(image=>image.component),
 records:findings,releaseAccepted:false},null,2));
const inventory=[];
for(const kind of ['gateway','adapter','decoder']){
 const meta=await json('work/m3-f10/'+kind+'-metafile.json');const paths=new Set();
 for(const output of Object.values(meta.outputs))for(const [path,value] of Object.entries(output.inputs))if(value.bytesInOutput>0&&path.startsWith('node_modules/'))paths.add(path);
 const packages=new Map();for(const path of paths){const parts=path.split('/');const root=parts[1].startsWith('@')?parts.slice(0,3).join('/'):parts.slice(0,2).join('/');
  if(packages.has(root))continue;const pkg=await json(root+'/package.json');const licensePath=pkg.name==='jose'?root+'/LICENSE.md':root+'/LICENSE';let licenseHash=null;try{licenseHash=sha(await readFile(licensePath));}catch{}
  packages.set(root,{name:pkg.name,version:pkg.version,license:pkg.license??null,licensePath,licenseSha256:licenseHash});
 }
 inventory.push({component:kind,runtimeVersion:'node24.22.0',bundledPackages:[...packages.values()]});
}
await writeFile('work/m3-f10/runtime-node-inventories.json',JSON.stringify({schema:1,components:inventory,lockfileSha256:sha(await readFile('package-lock.json'))},null,2));
console.log('Final-image license dispositions: '+findings.length+'; libXau notice included; unresolved attributions remain blocked pending independent review.');
