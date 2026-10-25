import {localStudioHarness,localStudioBrowserServer} from './local-studio-harness.mjs';
const h=await localStudioHarness();const web=await localStudioBrowserServer(h);
console.log('Synthetic Studio: http://127.0.0.1:5173 — isolated D1/R2, authenticated synthetic owner, no Meta/network provider. Session expires in one hour.');
console.log('Generate a draft, upload a JPEG in Media, then Preview & Schedule. Run mock step; wait one minute after creation, then step through status, publication and verification.');
const close=async()=>{await web.close();await h.dispose();process.exit(0);};process.once('SIGINT',close);process.once('SIGTERM',close);
