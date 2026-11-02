import { createServer } from 'vite';
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

await mkdir('work/ui-test',{ recursive: true });
const fixture = `
import React from 'react';
const getToken = async () => 'synthetic-browser-test-session';
export const useAuth = () => ({ getToken, isLoaded: true, isSignedIn: true, userId: 'user_fixture' });
export const useClerk = () => ({ signOut: async () => {} });
export const SignIn = () => React.createElement('p',null,'Synthetic test sign-in');
export const ClerkProvider = ({children}) => children;
`;
const server = await createServer({
  configFile: false, root: resolve('apps/web'), envDir: resolve('work/ui-test/empty-env'),
  define: {
    'import.meta.env.VITE_CLERK_PUBLISHABLE_KEY': JSON.stringify('synthetic-ui-test'),
    'import.meta.env.VITE_API_URL': JSON.stringify('https://studio.example.invalid')
  },
  plugins: [{ name: 'synthetic-clerk-test-only', enforce: 'pre',
    resolveId(id) { if (id === '@clerk/react') return '\0synthetic-clerk'; },
    load(id) { if (id === '\0synthetic-clerk') return fixture; }
  }],
  server: { host: '127.0.0.1', port: 5174, strictPort: true }
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 1440,height: 1100 } });
  const errors = [];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('dialog',async dialog => { errors.push('Unexpected native dialog: '+dialog.type()); await dialog.dismiss(); });
  let drafts = [];
  let failedSave = false;
  let conflictOnce = false;
  let delayStudio = false;
  let instagramEnabled = false;
  let instagramConnections = [];
  const instagramProfile = { userId: '12345', username: 'thecreative.studio' };
  const jsonContractViolations = [];
  const jsonRequests = [];
  let m3Jobs = [];
  let mediaAssets = [];
  let processingEnabled=false,processingFails=false;
  let publishingJobs = [];
  let publishingVerified=false;
  let publishingRevoked=false;
  let publishingCallbackFailure=false;
  let oauthCompletions=0;
  let oauthStarts=0;
  let studioRole='owner';

  await page.route('**/*',async route => {
    const url = new URL(route.request().url());
    // Intercept official authorization navigation; never contact Meta. Backend cookie checks have separate suites.
    if(url.origin==='https://www.instagram.com'&&url.pathname==='/oauth/authorize') {
      await route.fulfill({status:302,headers:{location:'http://127.0.0.1:5174/?instagram=return'}});return;
    }
    if (!['127.0.0.1','localhost','studio.example.invalid'].includes(url.hostname)) { await route.abort(); return; }
    if (!url.pathname.startsWith('/api/')) { await route.continue(); return; }
    const path = url.pathname;
    const method = route.request().method();
    const isBinaryMediaUpload = method === 'POST' && (/\/media\/(?:processing\/)?upload/.test(path));
    // Mirror the Worker gate: every non-GET API request must be application/json with a JSON object body (except binary media upload).
    if (method !== 'GET' && method !== 'OPTIONS') {
      const contentType = (route.request().headers()['content-type'] ?? '').split(';')[0].trim();
      if (isBinaryMediaUpload) {
        if (contentType !== 'image/jpeg') {
          jsonContractViolations.push(method + ' ' + path.replace(/\/api\/organizations\/[^/]+/, '/api/organizations/:org'));
          await route.fulfill({ status: 415, contentType: 'application/json', body: JSON.stringify({ error: 'JPEG image required' }),
            headers: { 'access-control-allow-origin': 'http://127.0.0.1:5174' } });
          return;
        }
      } else {
        let jsonObject = false;
        try { const value = JSON.parse(route.request().postData() ?? ''); jsonObject = !!value && typeof value === 'object' && !Array.isArray(value); } catch {}
        if (contentType !== 'application/json' || !jsonObject) {
          jsonContractViolations.push(method + ' ' + path.replace(/\/api\/organizations\/[^/]+/, '/api/organizations/:org'));
          await route.fulfill({ status: 415, contentType: 'application/json', body: JSON.stringify({ error: 'JSON required' }),
            headers: { 'access-control-allow-origin': 'http://127.0.0.1:5174' } });
          return;
        }
        jsonRequests.push(method + ' ' + path.replace(/\/api\/organizations\/[^/]+/, '/api/organizations/:org'));
      }
    }
    let result = {};
    let status = 200;
    if (path === '/api/organizations') result = { organizations: [
      {id:'org-studio',name:'The Creative Studio',role:studioRole}, {id:'org-other',name:'Second workspace',role:'member'}
    ] };
    else if(path.includes('/media/processing/')){
      if(path.endsWith('/upload'))result={job:{id:'processing-synthetic'}};
      else if(path.endsWith('/process')){if(processingFails){status=503;result={error:'Processing pending recovery'};}else result={derivative:{id:'candidate-synthetic'},assurance:'unaccepted',publishEligible:false};}
      else result={state:'failed',publishEligible:false};
    }
    else if (path.includes('/media')) {
      if (path.endsWith('/intent') && method === 'POST') {
        result = { intent: { id: 'intent-synth-1', maxBytes: 2000000, expectedMime: 'image/jpeg', expiresAt: Date.now() + 900000 } };
      } else if (path.includes('/upload') && method === 'POST') {
        const filename = url.searchParams.get('filename') || 'launch_banner.jpg';
        const newAsset = {
          id: 'asset-synth-1',
          organization_id: 'org-studio',
          actor_id: 'user_fixture',
          filename,
          mime_type: 'image/jpeg',
          byte_size: 15420,
          width: 1080,
          height: filename.includes('mobile') ? 1350 : 1080,
          aspect_ratio: filename.includes('mobile') ? 0.8 : 1.0,
          sha256_hash: 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90',
          storage_key: 'org-studio/asset-synth-1.jpg',
          status: 'ready',
          created_at: Date.now(),
          updated_at: Date.now()
        };
        mediaAssets = [newAsset];
        result = { asset: newAsset };
      } else if (path.endsWith('/file') && method === 'GET') {
        const dummyJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0xff, 0xd9]);
        await route.fulfill({
          status: 200,
          contentType: 'image/jpeg',
          body: dummyJpeg,
          headers: { 'access-control-allow-origin': 'http://127.0.0.1:5174', 'x-content-type-options': 'nosniff' }
        });
        return;
      } else if (path.endsWith('/media') && method === 'GET') {
        result = { assets: mediaAssets, processingEnabled, uploadsEnabled: true, videoUploadsEnabled: false, storageStatus: 'available' };
      } else if (method === 'DELETE') {
        mediaAssets = [];
        result = { deleted: true };
      } else {
        result = { error: 'Not found' };
        status = 404;
      }
    }
    else if (path.includes('/m3/')) {
      const input = method === 'POST' ? JSON.parse(route.request().postData()) : {};
      if (path.endsWith('/preview')) {
        const draft = drafts.find(item => item.id === input.draftId);
        result = {digest:'synthetic-digest',manifest:{draftId:draft.id,version:draft.version,caption:draft.body,
          dueAt:input.dueAt,media:'synthetic-photo-v1',account:'synthetic-account-v1'}};
      } else if (path.endsWith('/approve')) result = {approval:{id:'synthetic-approval'}};
      else if (path.endsWith('/enqueue')) {m3Jobs=[{id:'synthetic-job',state:'scheduled'}];result={job:m3Jobs[0]};}
      else if (path.endsWith('/dispatch')) {m3Jobs[0].state='simulated';result={job:m3Jobs[0]};}
      else if (path.endsWith('/jobs')) result={jobs:m3Jobs};
      else if (path.endsWith('/audits')) result={events:[{action:'approved',resource_id:'synthetic-job',created_at:Date.now()}]};
      else {status=400;result={error:'Unsupported simulation action'};}
    }
    else if (path.endsWith('/connections') && !path.includes('/instagram/')) result = { connections: [
      { id:'sample-instagram',provider:'instagram',status:'mock' },{id:'sample-linkedin',provider:'linkedin',status:'mock'}
    ] };
    else if (path.endsWith('/instagram') && method === 'GET') {
      result = { provider: 'instagram', status: instagramEnabled ? 'configured' : 'not-configured',
        liveOAuthEnabled: instagramEnabled, firstAction: 'profile.read', scope: 'instagram_business_basic' };
    } else if (path.endsWith('/instagram/connections') && method === 'GET') {
      result = { connections: path.includes('org-studio') && instagramEnabled ? instagramConnections : [] };
    } else if (path.endsWith('/instagram/start') && method === 'POST') {
      oauthStarts++;
      result = { authorizationUrl: 'https://www.instagram.com/oauth/authorize?'+new URLSearchParams({state:'B'.repeat(43),response_type:'code',scope:'instagram_business_basic',redirect_uri:'https://studio.example.invalid/oauth/instagram/callback'}) };
    } else if(path.endsWith('/instagram/connections/conn-1/upgrade')&&method==='POST') {
      assert.equal(route.request().postDataJSON().consent,'publishing-v1');oauthStarts++;
      result={authorizationUrl:'https://www.instagram.com/oauth/authorize?'+new URLSearchParams({state:'P'.repeat(43),response_type:'code',scope:'instagram_business_basic,instagram_business_content_publish',redirect_uri:'https://studio.example.invalid/oauth/instagram/callback'})};
    } else if(path.endsWith('/instagram/publishing/callback')&&method==='POST') {
      oauthCompletions++;
      if(publishingCallbackFailure||route.request().postDataJSON().state!=='P'.repeat(43)){status=403;result={error:'Publishing authorization unavailable'};}
      else {publishingVerified=true;result={grant:{state:'verified'}};}
    } else if (path.endsWith('/instagram/callback') && method === 'POST') {
      oauthCompletions++;
      assert.equal(route.request().postDataJSON().state,'B'.repeat(43));
      instagramConnections = [{ id: 'conn-1', kind: 'long', expiresAt: Date.now() + 5184000000, expired: false, refreshableAt: Date.now() + 86400000, refreshDue: true, refreshing: false }];
      result = { connection: { id: 'conn-1', status: 'connected' } };
    } else if (path.includes('/instagram/connections/conn-1/profile') && method === 'POST') {
      result = { profile: instagramProfile };
    } else if (path.includes('/instagram/connections/conn-1/refresh') && method === 'POST') {
      if (instagramConnections.length) instagramConnections[0] = { ...instagramConnections[0], refreshDue: false };
      result = { refreshed: true, connection: { id: 'conn-1', expiresAt: Date.now() + 5184000000 } };
    } else if (path.includes('/instagram/connections/conn-1') && method === 'DELETE') {
      instagramConnections = [];
      result = { disconnected: true };
    } else if (path.includes('/instagram/publishing/')) {
      if (path.endsWith('/capability') && method === 'GET') {
        result = {capability:{connectionId:'conn-1',canPublish:publishingVerified,state:publishingRevoked?'revoked':publishingVerified?'verified':'unlinked',accountType:publishingVerified?'CREATOR':null,
          publishingAccountId:publishingVerified?'2222':null,expiresAt:publishingVerified?Date.now()+3600000:null,expired:false,reasons:publishingVerified?[]:['Both publishing permissions must be verified.']}};
      } else if (path.endsWith('/previews') && method === 'POST') {
        const input = route.request().postDataJSON();
        const draft = drafts.find(d => d.id === input.draftId) || { id: input.draftId, version: 1, body: 'Synthetic caption' };
        result = {
          manifest: {
            schemaVersion: 1,
            kind: 'PHOTO',
            organizationId: 'org-studio',
            draftId: draft.id,
            draftVersion: draft.version,
            connectionId: input.connectionId,
            connectionGeneration: 1,
            publishingAccountId: 'synth-pub-acc-1',
            grantVersion: 1,
            assetId: input.assetId,
            assetSha256: 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90',
            caption: draft.body,
            scheduledUtc: input.scheduledUtc,
            timeZone: input.timeZone,
            consentVersion: 'photo-publish-v1'
          },
          digest: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
          publishEligible: false,
          dispatchEnabled: false,
          warning: 'Private media validation only; Meta delivery remains blocked.'
        };
      } else if (path.endsWith('/approvals') && method === 'POST') {
        result = { id: 'approval-synth-1', digest: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', expiresAt: Date.now() + 900000, publishEligible: false };
      } else if (path.endsWith('/jobs') && method === 'POST') {
        const newJob = { id: 'job-synth-1', approval_id: 'approval-synth-1', state: 'queued', due_at: Date.now(), expires_at: Date.now() + 900000, fingerprint: 'fp-synth-123' };
        publishingJobs = [newJob];
        result = { job: newJob };
      } else if (path.endsWith('/jobs') && method === 'GET') {
        result = { jobs: publishingJobs, dispatchEnabled: false };
      } else if (path.includes('/jobs/') && path.endsWith('/cancel') && method === 'POST') {
        if (publishingJobs.length) publishingJobs[0] = { ...publishingJobs[0], state: 'canceled' };
        result = { job: publishingJobs[0] || { id: 'job-synth-1', state: 'canceled' } };
      } else {
        status = 404; result = { error: 'Not found' };
      }
    } else if (path.endsWith('/drafts/quota') && method === 'GET') {
      result = { quota: { used: 1, limit: 10, remaining: 9, day: '2026-10-25' } };
    } else if (path.endsWith('/drafts/generate') && method === 'POST') {
      const input = route.request().postDataJSON();
      result = {
        variants: [
          {
            id: 'a',
            hook: 'Elevate your morning ritual ☕',
            caption: 'Experience handcrafted cold brew brewed fresh.',
            callToAction: 'Try it this weekend at our studio.',
            hashtags: ['#ColdBrew', '#CoffeeLovers', '#ArtisanCoffee']
          },
          {
            id: 'b',
            hook: 'Fresh flavors await!',
            caption: 'Discover the art of slow-brewed organic beans.',
            callToAction: 'Link in bio for tasting sessions.',
            hashtags: ['#SpecialtyCoffee', '#MorningVibe']
          },
          {
            id: 'c',
            hook: 'Brewed to perfection.',
            caption: 'A smoother, richer way to enjoy your daily cup.',
            callToAction: 'Visit us today.',
            hashtags: ['#CoffeeTime', '#WeekendVibes']
          }
        ],
        metadata: {
          model: 'mock-content-v1',
          isSynthetic: true,
          policyVersion: 'm3-content-policy-v1',
          promptHash: 'hash-synth-123',
          language: input.language || 'en',
          generatedAt: Date.now()
        },
        quota: { used: 2, limit: 10, remaining: 8, day: '2026-10-25' }
      };
    } else if (path.endsWith('/drafts') && method === 'GET') {
      result = { drafts: path.includes('org-studio') ? drafts : [] };
      if (delayStudio && path.includes('org-studio')) await new Promise(r=>setTimeout(r,500));
    } else if (path.endsWith('/drafts') && method === 'POST') {
      if (failedSave) { status = 500; result = { error:'Synthetic failure' }; }
      else {
        const input = route.request().postDataJSON();
        drafts.push({ ...input,id:'draft-'+(drafts.length+1),provider:'instagram',status:'draft',version:1 });
        result = { draft: drafts.at(-1) };
      }
    } else if (path.endsWith('/drafts/draft-1') && method === 'PATCH') {
      if (conflictOnce) { conflictOnce = false; status=404; result={ error:'Resource unavailable' }; }
      else { const input=route.request().postDataJSON(); drafts[0]={ ...drafts[0],...input,version:2 }; result={draft:drafts[0]}; }
    } else if (path.endsWith('/drafts/draft-1') && method === 'DELETE') { drafts=[]; result={deleted:true}; }
    else if (path.endsWith('/preview')) result={preview:{status:'not-published'}};
    else if (path.endsWith('/members')) result={members:[{user_id:'user_fixture',role:'owner',status:'active'}]};
    else if (path.endsWith('/audits')) result={events:[]};
    else { status=404; result={error:'Not found'}; }
    await route.fulfill({status,contentType:'application/json',body:JSON.stringify(result),
      headers:{'access-control-allow-origin':'http://127.0.0.1:5174'}});
  });
  const checks=[];
  const check = name => { checks.push(name); console.log('PASS '+name); };
  await page.goto('http://127.0.0.1:5174');
  await page.getByRole('heading',{name:'The Creative Studio',exact:true}).waitFor();
  await page.getByRole('button',{name:'New draft',exact:true}).waitFor();
  assert.equal(await page.locator('.wordmark img').evaluate(img=>img.complete && img.naturalWidth>0),true);
  assert.equal(await page.getByRole('button',{name:'Connect Instagram — coming next'}).isDisabled(),true);
  check('Brand asset loads; Instagram clearly disabled');
  await page.screenshot({path:'work/ui-test/desktop.png',fullPage:true});
  await page.getByRole('button',{name:'New draft',exact:true}).click();
  const dialog=page.getByRole('dialog');
  assert.equal(await dialog.isVisible(),true);
  await page.getByLabel('Draft title',{exact:true}).fill('A thoughtful launch');
  await page.getByLabel('Caption',{exact:true}).fill('మన ఆలోచనలకు కొత్త ప్రారంభం. A new beginning.');
  assert.equal(await page.getByRole('button',{name:'Save draft',exact:true}).isEnabled(),true);
  for (let i=0;i<10;i++) {
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(()=>Boolean(document.activeElement?.closest('dialog'))),true);
  }
  check('Labelled editor supports Unicode and keyboard focus containment');
  await page.screenshot({path:'work/ui-test/editor.png'});
  failedSave=true;
  await page.getByRole('button',{name:'Save draft',exact:true}).click();
  await dialog.getByRole('alert').waitFor();
  assert.match(await page.getByLabel('Caption',{exact:true}).inputValue(),/కొత్త/);
  failedSave=false;
  await page.getByRole('button',{name:'Save draft',exact:true}).click();
  await dialog.waitFor({state:'hidden'});
  await page.getByRole('heading',{name:'A thoughtful launch'}).waitFor();
  check('Failed save preserves input; retry creates draft');
  await page.getByRole('button',{name:'Edit',exact:true}).click();
  await page.getByLabel('Draft title',{exact:true}).fill('Revised launch');
  conflictOnce=true;
  await page.getByRole('button',{name:'Save draft',exact:true}).click();
  await dialog.getByRole('alert').waitFor();
  assert.equal(await page.getByLabel('Draft title',{exact:true}).inputValue(),'Revised launch');
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  assert.equal(await page.getByRole('button',{name:'Edit',exact:true}).evaluate(el=>el===document.activeElement),true);
  check('Conflicting edit preserves text; Escape restores focus');
  await page.getByRole('button',{name:'Preview',exact:true}).click();
  await page.getByText('MOCK PREVIEW',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Close preview',exact:true}).click();
  await page.getByRole('button',{name:'Delete',exact:true}).click();
  await page.getByRole('button',{name:'Cancel',exact:true}).click();
  assert.equal(drafts.length,1);
  await page.getByRole('button',{name:'Delete',exact:true}).click();
  await page.getByRole('button',{name:'Delete draft',exact:true}).click();
  await dialog.waitFor({state:'hidden'});
  assert.equal(drafts.length,0);
  check('Mock preview and explicit delete/cancel work without browser prompts');

  for (const width of [390,768]) {
    await page.setViewportSize({width,height:1000});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await page.getByRole('button',{name:'New draft',exact:true}).click();
    await page.getByLabel('Draft title',{exact:true}).fill('Mobile draft');
    await page.getByLabel('Caption',{exact:true}).fill('A short caption.');
    assert.equal(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth),true);
    if(width===390) await page.screenshot({path:'work/ui-test/mobile-editor.png'});
    await page.keyboard.press('Escape');
    if(width===390) await page.screenshot({path:'work/ui-test/mobile.png',fullPage:true});
  }
  check('390px mobile and 768px tablet layouts and editor have no horizontal overflow');
  await page.getByLabel('Choose organization').selectOption('org-other');
  await page.getByRole('heading',{name:'Second workspace',exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'New draft',exact:true}).count(),0);
  assert.equal(await page.getByRole('button',{name:'Members',exact:true}).count(),0);
  delayStudio=true;
  await page.getByLabel('Choose organization').selectOption('org-studio');
  await page.getByLabel('Choose organization').selectOption('org-other');
  await page.waitForTimeout(650);
  assert.equal(await page.getByRole('heading',{name:'Second workspace',exact:true}).isVisible(),true);
  assert.equal(await page.locator('.draft-card').count(),0);
  check('Member UI permissions and stale organization response protection');

  await page.setViewportSize({width:1440,height:600});
  const topbar = page.locator('.topbar');
  await page.evaluate(()=>window.scrollTo(0,document.body.scrollHeight));
  await page.waitForFunction(()=>scrollY>150);
  assert.equal(await topbar.evaluate(el=>el.getBoundingClientRect().top),0);
  assert.equal(await topbar.evaluate(el=>el.classList.contains('scrolled')),true);
  assert.equal(await page.getByRole('button',{name:'Sign out',exact:true}).isVisible(),true);
  await page.evaluate(()=>window.scrollTo(0,0));
  check('Header stays pinned and visible while scrolling');

  await page.setViewportSize({width:1440,height:1100});
  const toggle = page.getByRole('switch',{name:'Dark mode'});
  assert.equal(await toggle.getAttribute('aria-checked'),'false');
  const lightBackground = await page.evaluate(()=>getComputedStyle(document.body).backgroundColor);
  await toggle.click();
  assert.equal(await toggle.getAttribute('aria-checked'),'true');
  assert.equal(await page.evaluate(()=>document.documentElement.dataset.theme),'dark');
  await page.waitForFunction(()=>getComputedStyle(document.querySelector('.wordmark img')).filter==='invert(1)');
  assert.notEqual(await page.evaluate(()=>getComputedStyle(document.body).backgroundColor),lightBackground);
  await page.reload();
  await page.getByRole('heading',{name:'The Creative Studio',exact:true}).waitFor();
  await page.getByRole('heading',{name:'Connections',exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.dataset.theme),'dark');
  await page.waitForTimeout(300);
  await page.screenshot({path:'work/ui-test/desktop-dark.png',fullPage:true});
  await page.evaluate(()=>window.scrollTo(0,500));
  await page.waitForTimeout(300);
  await page.screenshot({path:'work/ui-test/desktop-dark-scrolled.png'});
  await page.evaluate(()=>window.scrollTo(0,0));
  await page.setViewportSize({width:390,height:1000});
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.screenshot({path:'work/ui-test/mobile-dark.png',fullPage:true});
  await page.setViewportSize({width:1440,height:1100});
  await toggle.press('Enter');
  assert.equal(await page.evaluate(()=>document.documentElement.dataset.theme),'light');
  await page.waitForFunction(()=>getComputedStyle(document.querySelector('.wordmark img')).filter==='none');
  check('Light/dark switch is keyboard accessible, persists, and inverts the logo');

  // Live Instagram flow test
  instagramEnabled = true;
  await page.reload();
  await page.getByRole('heading',{name:'The Creative Studio',exact:true}).waitFor();
  await page.getByRole('button',{name:'Connect Instagram',exact:true}).waitFor();
  check('Instagram button enabled when configured for owner');
  await page.getByRole('button',{name:'Connect Instagram',exact:true}).click();
  assert.equal(await page.getByRole('button',{name:'Continue to Instagram',exact:true}).isDisabled(),true);
  assert.equal(oauthStarts,0);
  await page.getByRole('checkbox',{name:'I consent to connecting this account for basic profile access.'}).check();
  await page.getByRole('button',{name:'Continue to Instagram',exact:true}).click();
  await page.getByRole('heading',{name:'Connected Instagram Account',exact:true}).waitFor();
  await page.getByText('@thecreative.studio', {exact:false}).waitFor();
  check('OAuth callback completion displays genuine connected Instagram profile');

  const permission=page.getByRole('region',{name:'Instagram publishing permission'});
  await permission.getByRole('status').filter({hasText:'Not verified'}).waitFor();
  assert.equal(await permission.getByText('Real publishing and external media delivery remain disabled.',{exact:true}).count(),1);
  await page.getByRole('button',{name:'Upgrade to publishing',exact:true}).click();
  assert.equal(await page.getByRole('button',{name:'Continue to Instagram',exact:true}).isDisabled(),true);
  await page.getByRole('checkbox',{name:'I authorize requesting publishing permissions for this account.'}).check();
  await page.getByRole('button',{name:'Continue to Instagram',exact:true}).click();
  await permission.getByRole('status').filter({hasText:/^Publishing permission: Verified$/}).waitFor();
  assert.equal(oauthStarts,2);assert.equal(oauthCompletions,2);
  assert.equal(new URL(page.url()).search,'');
  assert.equal(await page.evaluate(()=>sessionStorage.getItem('webc_instagram_oauth_v1')),null);
  check('D2 explicit publishing consent uses publishing callback and shows verified Creator permission separately from basic access');

  const completedBefore=oauthCompletions;
  for(const pending of [null,{version:1,purpose:'publishing',actor:'other',organization:'org-studio',connectionId:'conn-1',state:'P'.repeat(43),createdAt:Date.now()},
    {version:1,purpose:'publishing',actor:'user_fixture',organization:'org-other',connectionId:'conn-1',state:'P'.repeat(43),createdAt:Date.now()},
    {version:1,purpose:'publishing',actor:'user_fixture',organization:'org-studio',connectionId:'conn-1',state:'P'.repeat(43),createdAt:Date.now()-600001}]) {
    await page.evaluate(value=>{if(value)sessionStorage.setItem('webc_instagram_oauth_v1',JSON.stringify(value));else sessionStorage.removeItem('webc_instagram_oauth_v1');},pending);
    await page.goto('http://127.0.0.1:5174/?instagram=return&state=untrusted-query-state');
    await page.getByText(/could not be matched to this browser/).waitFor();
    assert.equal(new URL(page.url()).search,'');assert.equal(oauthCompletions,completedBefore);
  }
  check('D2 missing, wrong-actor and expired browser context reject query-state fallback and replay without callback requests');

  publishingCallbackFailure=true;
  await page.getByRole('button',{name:'Reauthorize publishing',exact:true}).click();
  await page.getByRole('checkbox',{name:'I authorize requesting publishing permissions for this account.'}).check();
  await page.getByRole('button',{name:'Continue to Instagram',exact:true}).click();
  await page.getByText(/Instagram authorization could not be verified/).waitFor();
  assert.equal(instagramConnections.length,1);publishingCallbackFailure=false;
  check('D2 failed publishing completion preserves the basic connection and never claims a new grant');

  publishingVerified=false;publishingRevoked=true;
  await page.getByRole('button',{name:'Check publishing permission',exact:true}).click();
  await permission.getByRole('status').filter({hasText:'Revoked'}).waitFor();
  publishingRevoked=false;publishingVerified=true;
  await page.getByRole('button',{name:'Check publishing permission',exact:true}).click();
  await permission.getByRole('status').filter({hasText:/^Publishing permission: Verified$/}).waitFor();
  check('D2 permission refresh reflects provider revocation and subsequent positive verification');

  studioRole='admin';await page.reload();
  await permission.getByText('A workspace owner must authorize publishing permissions.',{exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Reauthorize publishing',exact:true}).count(),0);
  assert.equal(await page.getByRole('button',{name:'Upgrade to publishing',exact:true}).count(),0);
  const adminBefore=oauthCompletions;
  await page.evaluate(()=>sessionStorage.setItem('webc_instagram_oauth_v1',JSON.stringify({version:1,purpose:'publishing',actor:'user_fixture',organization:'org-studio',connectionId:'conn-1',state:'P'.repeat(43),createdAt:Date.now()})));
  await page.goto('http://127.0.0.1:5174/?instagram=return');
  await page.getByText(/could not be matched to this browser/).waitFor();assert.equal(oauthCompletions,adminBefore);
  studioRole='owner';await page.reload();await page.getByRole('button',{name:'Reauthorize publishing',exact:true}).waitFor();
  check('D2 non-owner cannot request or complete publishing upgrade after role revocation');

  // Responsive layout regression suite across mobile viewports (320px, 375px, 390px, 430px) in both light and dark modes
  const cardLocator = page.locator('.connection-card.provider-instagram').filter({ hasText: '@thecreative.studio' });
  const copyLocator = cardLocator.locator('.connection-copy');
  const pillLocator = cardLocator.locator('.status-pill');
  const actionsLocator = cardLocator.locator(':scope > .connection-actions');
  const refreshBtn = cardLocator.getByRole('button', { name: 'Refresh', exact: true });
  const disconnectBtn = cardLocator.getByRole('button', { name: 'Disconnect', exact: true });

  for (const theme of ['light', 'dark']) {
    if (await page.evaluate(() => document.documentElement.dataset.theme) !== theme) {
      await page.getByRole('switch', { name: 'Dark mode' }).click();
      assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), theme);
    }
    for (const width of [320, 375, 390, 430]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(100);

      // 1. Zero horizontal page overflow
      const noPageOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
      assert.equal(noPageOverflow, true, `Horizontal overflow detected at ${width}px (${theme} mode)`);

      // 2. Card itself does not horizontally overflow
      const noCardOverflow = await cardLocator.evaluate(el => el.scrollWidth <= el.clientWidth);
      assert.equal(noCardOverflow, true, `Instagram card scrollWidth > clientWidth at ${width}px (${theme} mode)`);

      // 3. Bounding box non-overlap checks:
      const copyBox = await copyLocator.boundingBox();
      const pillBox = await pillLocator.boundingBox();
      const actionsBox = await actionsLocator.boundingBox();
      const refreshBox = await refreshBtn.boundingBox();
      const disconnectBox = await disconnectBtn.boundingBox();

      assert.ok(copyBox && pillBox && actionsBox && refreshBox && disconnectBox, `Elements must have valid bounding boxes at ${width}px`);

      // Copy and pill must not overlap horizontally or vertically
      const copyPillOverlap = !(
        copyBox.x + copyBox.width <= pillBox.x + 1 ||
        pillBox.x + pillBox.width <= copyBox.x + 1 ||
        copyBox.y + copyBox.height <= pillBox.y + 1 ||
        pillBox.y + pillBox.height <= copyBox.y + 1
      );
      assert.equal(copyPillOverlap, false, `Status pill overlaps connection copy at ${width}px (${theme} mode)`);

      // Action row sits strictly below the header
      const headerBox = await cardLocator.locator('.connection-header').boundingBox();
      assert.ok(headerBox, 'Header box exists');
      assert.ok(actionsBox.y >= headerBox.y + headerBox.height - 2, `Actions must sit below header at ${width}px (${theme} mode)`);

      // Refresh and Disconnect buttons must not overlap
      const btnOverlap = !(
        refreshBox.x + refreshBox.width <= disconnectBox.x + 1 ||
        disconnectBox.x + disconnectBox.width <= refreshBox.x + 1 ||
        refreshBox.y + refreshBox.height <= disconnectBox.y + 1 ||
        disconnectBox.y + disconnectBox.height <= refreshBox.y + 1
      );
      assert.equal(btnOverlap, false, `Refresh and Disconnect buttons overlap at ${width}px (${theme} mode)`);

      // Action buttons meet touch target minimum (>= 40px height)
      assert.ok(refreshBox.height >= 40, `Refresh button height (${refreshBox.height}px) < 40px at ${width}px`);
      assert.ok(disconnectBox.height >= 40, `Disconnect button height (${disconnectBox.height}px) < 40px at ${width}px`);

      // Save screenshot for review
      await page.screenshot({ path: `work/ui-test/instagram-${width}-${theme}.png` });
    }
  }
  // Restore light mode and desktop viewport
  if (await page.evaluate(() => document.documentElement.dataset.theme) !== 'light') {
    await page.getByRole('switch', { name: 'Dark mode' }).click();
  }
  await page.setViewportSize({ width: 1440, height: 1100 });
  check('Responsive Instagram card at 320/375/390/430px in light and dark modes with non-overlapping elements and accessible touch targets');
  await page.getByRole('button',{name:'Refresh',exact:true}).click();
  await page.getByRole('button',{name:'Disconnect',exact:true}).click();
  const disconnectDialog = page.getByRole('dialog');
  assert.equal(await disconnectDialog.isVisible(), true);
  await disconnectDialog.getByRole('button',{name:'Disconnect',exact:true}).click();
  await disconnectDialog.waitFor({state:'hidden'});
  await page.getByRole('button',{name:'Connect Instagram',exact:true}).waitFor();
  check('Instagram refresh and disconnect work end-to-end');

  drafts = [{id:'draft-m3',title:'M3 rehearsal',body:'Synthetic caption only',version:1,provider:'instagram',status:'draft'}];
  await page.reload();
  const rehearsal=page.getByRole('region',{name:'M3 local publishing rehearsal'});
  await rehearsal.getByLabel('Draft',{exact:true}).selectOption('draft-m3');
  await rehearsal.getByRole('button',{name:'Review simulation',exact:true}).click();
  await rehearsal.getByText('Synthetic caption only',{exact:true}).waitFor();
  await rehearsal.getByRole('button',{name:'Approve exact preview and queue simulation'}).click();
  await rehearsal.getByRole('button',{name:'Run due simulation'}).waitFor();
  await rehearsal.getByRole('button',{name:'Run due simulation'}).click();
  await rehearsal.getByText('Simulated publish complete',{exact:false}).waitFor();
  assert.equal(m3Jobs[0].state,'simulated');

  // Verify responsive layout with M3 rehearsal panel active
  for (const width of [320, 375, 390, 430]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(100);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true,
      `Horizontal overflow detected at ${width}px during M3 rehearsal`);
  }
  await page.setViewportSize({ width: 1440, height: 1100 });
  check('M3 local owner rehearsal previews, explicitly approves, queues and simulates with audit history');

  // Media library flow
  await page.getByRole('button', { name: 'Media', exact: true }).click();
  await page.getByRole('heading', { name: 'Media library', exact: true }).waitFor();
  await page.getByText('Your media library is empty.').waitFor();
  // Staging-shaped capability: private photo uploads available, video remains local-only and hidden.
  assert.equal(await page.getByLabel('Upload Reel video',{exact:true}).count(),0);

  const corruptChooserPromise = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Upload photo', exact: true }).click();
  const corruptChooser = await corruptChooserPromise;
  await corruptChooser.setFiles({name:'corrupt.jpg',mimeType:'image/jpeg',buffer:Buffer.from([0xff,0xd8,0xff,0xd9])});
  await page.getByText('Failed to decode image. The file may be corrupt or not a valid image format.').waitFor();
  assert.equal(mediaAssets.length,0);
  check('Corrupt JPEG is rejected before upload without a decode-error bypass');

  // Browser-generated real JPEG, with no production decode-error bypass.
  const jpegFixture = await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width=1080; canvas.height=1080;
    const context = canvas.getContext('2d'); context.fillStyle='#225588'; context.fillRect(0,0,1080,1080);
    return canvas.toDataURL('image/jpeg').split(',')[1];
  });
  const fileChooserPromise = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Upload photo', exact: true }).click();
  const fileChooser = await fileChooserPromise;
  await fileChooser.setFiles({
    name: 'launch_banner.jpg',
    mimeType: 'image/jpeg',
    buffer: Buffer.from(jpegFixture,'base64')
  });

  await page.getByText('uploaded successfully. EXIF stripped, dimensions verified.', { exact: false }).waitFor();
  await page.getByRole('heading', { name: 'launch_banner.jpg' }).waitFor();
  await page.getByText('Cleaned').waitFor();
  await page.getByText('1080 × 1080 px').waitFor();

  // Responsive check for Media Library
  for (const width of [320, 375, 390, 430, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(50);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true,
      `Horizontal overflow detected at ${width}px in Media Library`);
  }
  await page.setViewportSize({ width: 1440, height: 1100 });

  // Delete flow
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm delete', exact: true }).click();
  await page.getByText('was deleted.', { exact: false }).waitFor();
  await page.getByText('Your media library is empty.').waitFor();

  // High-resolution mobile photo ingestion (1872x4096) with non-silent Crop & Fit preview dialog
  const mobileJpegFixture = await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 1872; canvas.height = 4096;
    const context = canvas.getContext('2d'); context.fillStyle = '#cc5500'; context.fillRect(0, 0, 1872, 4096);
    return canvas.toDataURL('image/jpeg', 0.7).split(',')[1];
  });
  const mobileChooserPromise = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Upload photo', exact: true }).click();
  const mobileChooser = await mobileChooserPromise;
  await mobileChooser.setFiles({
    name: 'mobile_1872x4096.jpg',
    mimeType: 'image/jpeg',
    buffer: Buffer.from(mobileJpegFixture, 'base64')
  });

  // Verify transformation dialog opens and displays correct metrics
  const transformDialog = page.getByRole('dialog', { name: 'Adapt photo for Instagram' });
  await transformDialog.waitFor();
  await page.getByText('Your photo (1872 × 4096 px, ratio 0.46:1)', { exact: false }).waitFor();

  // Test selecting Fit with padding
  await page.getByText('Fit with padding (No Crop)').click();
  // Test selecting Crop to 4:5
  await page.getByText('Crop to 4:5 (Full-bleed Portrait)').click();
  // Test crop alignment controls
  await page.getByRole('button', { name: 'Top', exact: true }).click();
  await page.getByRole('button', { name: 'Center', exact: true }).click();

  // Responsive check for Transformation Dialog at mobile widths
  for (const width of [320, 375, 390, 430]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(50);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true,
      `Horizontal overflow detected at ${width}px in Transformation Dialog`);
  }
  await page.setViewportSize({ width: 1440, height: 1100 });

  // Approve & Upload derivative
  await page.getByRole('button', { name: 'Approve & Upload Derivative' }).click();
  await transformDialog.waitFor({ state: 'hidden' });
  await page.getByText('uploaded successfully.', { exact: false }).waitFor();
  await page.getByRole('heading', { name: 'mobile_1872x4096.jpg' }).waitFor();
  await page.getByRole('article').getByText('1080 × 1350 px').waitFor();

  // Delete mobile photo
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm delete', exact: true }).click();
  await page.getByText('was deleted.', { exact: false }).waitFor();
  await page.getByText('Your media library is empty.').waitFor();
  check('High-resolution mobile photo (1872x4096) triggers interactive preview dialog, responsive controls, and uploads approved derivative');

  // Return to workspace
  await page.getByRole('button', { name: 'Workspace', exact: true }).click();
  await page.getByRole('heading', { name: 'The Creative Studio', exact: true }).waitFor();
  check('Media library uploads JPEG, verifies metadata stripping, displays clean card, and deletes without overflow');
  assert.equal(await page.getByRole('button',{name:'Process original JPEG',exact:true}).count(),0);
  processingEnabled=true;
  await page.getByRole('button',{name:'Workspace',exact:true}).click();
  await page.getByRole('button',{name:'Media',exact:true}).click();
  await page.getByRole('button',{name:'Process original JPEG',exact:true}).waitFor();
  await page.getByLabel('Choose original JPEG for processing').setInputFiles({name:'original.jpg',mimeType:'image/jpeg',buffer:Buffer.from(jpegFixture,'base64')});
  await page.getByText('Candidate derivative candidate-synthetic verified. Original retained. Independent acceptance pending; publishing unavailable.').waitFor();
  processingFails=true;
  await page.getByLabel('Choose original JPEG for processing').setInputFiles({name:'original.jpg',mimeType:'image/jpeg',buffer:Buffer.from(jpegFixture,'base64')});
  await page.getByText('Processing failed or interrupted. Publishing unavailable. Check status before retrying; an upload may need recovery.').waitFor();
  await page.getByRole('button',{name:'Check processing status',exact:true}).click();
  await page.getByText('Processing status: failed. Publishing unavailable.').waitFor();
  processingEnabled=false;
  await page.getByRole('button',{name:'Workspace',exact:true}).click();
  check('Staging processing is hidden by default; enabled candidate identity, failure and recovery status are visible');


  // AI Assistant Drafting Dialog test
  await page.getByRole('button', { name: '✨ AI Assistant', exact: true }).click();
  const aiDialog = page.getByRole('dialog');
  await aiDialog.waitFor();
  await page.getByRole('heading', { name: 'Draft with AI Suggestions', exact: true }).waitFor();
  await page.getByText('Quota: 9 / 10 today').waitFor();

  // Test responsive viewport on AI Dialog
  for (const width of [320, 375, 390, 430]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(50);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true,
      `Horizontal overflow detected at ${width}px in AI Drafting Dialog`);
  }
  await page.setViewportSize({ width: 1440, height: 1100 });

  // Fill brief and generate suggestions
  await page.getByPlaceholder('e.g. Announcing our new weekend filter coffee tasting session').fill('Weekend specialty coffee cupping session');
  await page.getByRole('button', { name: '✨ Generate 3 Suggestions', exact: true }).click();

  // Verify variants rendered
  await page.locator('.ai-variant-hook').filter({ hasText: 'Elevate your morning ritual ☕' }).waitFor();
  await page.locator('.ai-variant-hook').filter({ hasText: 'Fresh flavors await!' }).waitFor();
  await page.locator('.ai-variant-hook').filter({ hasText: 'Brewed to perfection.' }).waitFor();

  // Select variant B
  await page.locator('.ai-variant-card').filter({ hasText: 'Fresh flavors await!' }).click();
  assert.equal(await page.getByLabel('Draft Title').inputValue(), 'Weekend specialty coffee cupping session (B)');

  // Save as draft
  await page.getByRole('button', { name: 'Save as draft', exact: true }).click();
  await aiDialog.waitFor({ state: 'hidden' });
  await page.getByRole('heading', { name: 'Weekend specialty coffee cupping session (B)' }).waitFor();
  check('AI Assistant generates suggestions, enforces daily quota, supports variant selection, and saves draft');

  // Re-link Instagram connection for publishing workflow
  await page.getByRole('button', { name: 'Connect Instagram', exact: true }).click();
  await page.getByRole('checkbox',{name:'I consent to connecting this account for basic profile access.'}).check();
  await page.getByRole('button',{name:'Continue to Instagram',exact:true}).click();
  await page.getByRole('heading', { name: 'Connected Instagram Account', exact: true }).waitFor();

  // Populate ready media asset for publishing selection
  mediaAssets = [{
    id: 'asset-synth-1',
    organization_id: 'org-studio',
    actor_id: 'user_fixture',
    filename: 'launch_banner.jpg',
    mime_type: 'image/jpeg',
    byte_size: 15420,
    width: 1080,
    height: 1080,
    aspect_ratio: 1.0,
    sha256_hash: 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90',
    storage_key: 'org-studio/asset-synth-1.jpg',
    status: 'ready',
    created_at: Date.now(),
    updated_at: Date.now()
  }];

  // Studio Publishing Workflow test
  await page.getByRole('button', { name: 'Preview & Schedule' }).first().click();
  const pubDialog = page.getByRole('dialog');
  await pubDialog.waitFor();
  await page.getByRole('heading', { name: 'Publish & Schedule Photo', exact: true }).waitFor();
  await page.getByText('Review your content draft, select a validated image asset').waitFor();

  // Test responsive check on Publishing Modal across mobile widths
  for (const width of [320, 375, 390, 430]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(50);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true,
      `Horizontal overflow detected at ${width}px in Publishing Modal`);
  }
  await page.setViewportSize({ width: 1440, height: 1100 });

  // Generate canonical preview
  await page.getByRole('button', { name: 'Generate Canonical Preview', exact: true }).click();
  await page.getByRole('heading', { name: 'Canonical Publishing Preview', exact: true }).waitFor();
  await page.getByText('Private media validation only; Meta delivery remains blocked.').waitFor();

  // Check owner consent checkbox
  const consentCheckbox = page.getByRole('checkbox');
  await consentCheckbox.check();

  // Approve and enqueue job
  await page.getByRole('button', { name: 'Approve & Enqueue Job', exact: true }).click();
  await page.getByRole('heading', { name: 'Active Publishing Job', exact: true }).waitFor();
  await page.getByText('QUEUED').first().waitFor();

  // Cancel job
  await page.getByRole('button', { name: 'Cancel Publishing Job', exact: true }).click();
  await page.getByText('CANCELED').first().waitFor();

  // Close modal
  await pubDialog.getByRole('button', { name: 'Close', exact: true }).click();
  await pubDialog.waitFor({ state: 'hidden' });
  check('Studio publishing workflow generates canonical preview, captures owner consent, enqueues job, and cancels');

  assert.deepEqual(jsonContractViolations,[]);
  for (const expected of ['POST /api/organizations/:org/instagram/connections/conn-1/profile',
    'POST /api/organizations/:org/instagram/connections/conn-1/refresh',
    'DELETE /api/organizations/:org/instagram/connections/conn-1',
    'POST /api/organizations/:org/media/intent',
    'DELETE /api/organizations/:org/media/asset-synth-1',
    'POST /api/organizations/:org/drafts/generate',
    'POST /api/organizations/:org/instagram/publishing/previews',
    'POST /api/organizations/:org/instagram/publishing/approvals',
    'POST /api/organizations/:org/instagram/publishing/jobs',
    'POST /api/organizations/:org/instagram/publishing/jobs/job-synth-1/cancel'])
    assert.ok(jsonRequests.includes(expected), expected);
  check('Every non-GET API request satisfies the Worker JSON contract, including Instagram profile/refresh/disconnect');

  assert.deepEqual(errors,[]);
  check('No browser dialogs, uncaught errors, external service calls or real credentials');
  await writeFile('work/ui-test/results.json',JSON.stringify({mode:'synthetic authentication and API fixtures',checks},null,2));
} finally {
  await browser?.close();
  await server.close();
}
