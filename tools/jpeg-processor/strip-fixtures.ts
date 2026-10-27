import {readFile,writeFile} from 'node:fs/promises';
import {stripJpegMetadata,validateJpeg} from '../../packages/security/src/media-validation.ts';
import {assertPrivateJpegEnvelope} from '../../apps/mcp-server/src/jpeg-privacy-envelope.ts';
for(const name of ['baseline','progressive','orientation-6','linear-rgb','progressive-metadata']){
  const source=new Uint8Array(await readFile(`tests/fixtures/jpeg/${name}.jpg`));
  validateJpeg(source);const output=stripJpegMetadata(source);assertPrivateJpegEnvelope(output);
  await writeFile(`work/m3-final-five/${name}-stripped.jpg`,output);
}
