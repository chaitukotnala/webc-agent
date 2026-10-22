import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createSign, generateKeyPairSync } from 'node:crypto';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import { Store } from '@aiwebc/data';
import type { Identity } from '@aiwebc/identity';
import { authorize } from '@aiwebc/security';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import worker from '../apps/mcp-server/src/index.ts';

function encode(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function signedSession(subject: string, privateKey: string): string {
  const now = Math.floor(Date.now() / 1000);
  const input = `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode({
    iss: 'https://webc-test.clerk.accounts.dev',
    aud: 'http://127.0.0.1:8788',
    azp: 'http://127.0.0.1:5173',
    sub: subject,
    jti: 'jti_m1_worker_test',
    iat: now,
    nbf: now - 1,
    exp: now + 60,
    sts: 'active'
  })}`;
  const signer = createSign('RSA-SHA256');
  signer.update(input);
  signer.end();
  return `${input}.${signer.sign(privateKey, 'base64url')}`;
}

async function setup() {
  const miniflare = new Miniflare(convertV4MiniflareOptions({
    script: 'export default {}',
    modules: true,
    d1Databases: { DB: `tenant-test-${crypto.randomUUID()}` }
  }));
  try {
    const db = await miniflare.getD1Database('DB');
    const migration = await readFile(resolve('migrations/0001_identity_tenancy.sql'), 'utf8');
    const statements = migration.match(/\s*CREATE TRIGGER[\s\S]*?\nEND;|(?!\s*CREATE TRIGGER)[^;]+;/g) ?? [];
    for (const statement of statements) await db.prepare(statement).run();
    return { miniflare, db };
  } catch (error) {
    await miniflare.dispose();
    throw error;
  }
}

function identity(subject: string): Identity {
  return { subject, tokenId: `jti-${subject}` };
}

async function register(db: Awaited<ReturnType<Miniflare['getD1Database']>>, subject: string) {
  await new Store(db, identity(subject)).registerSelf();
}

test('D1 enforces tenant isolation, role capabilities, revocation, and atomic audit records', async () => {
  const { miniflare, db } = await setup();
  try {
    const owner = new Store(db, identity('user_owner'));
    const otherOwner = new Store(db, identity('user_other_owner'));
    const admin = new Store(db, identity('user_admin'));
    const member = new Store(db, identity('user_member'));
    for (const subject of ['user_owner', 'user_other_owner', 'user_admin', 'user_member'])
      await register(db, subject);

    const organization = await owner.createOrganization('  Studio  ');
    const otherOrganization = await otherOwner.createOrganization('Other studio');
    assert.equal(organization.name, 'Studio');
    await owner.setMember(organization.id, 'user_admin', 'admin');
    await owner.setMember(organization.id, 'user_member', 'member');

    const keys = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
    });
    const token = signedSession('user_owner', keys.privateKey);
    const env = {
      APP_ENV: 'local',
      CLERK_JWT_KEY: keys.publicKey,
      CLERK_ISSUER: 'https://webc-test.clerk.accounts.dev',
      CLERK_AUDIENCE: 'http://127.0.0.1:8788',
      DB: db
    };
    const apiRequest = (path: string, accessToken: string, method = 'GET', payload?: unknown) => {
      const headers = new Headers({ authorization: `Bearer ${accessToken}` });
      if (payload !== undefined) headers.set('content-type', 'application/json');
      return worker.fetch(new Request(`http://127.0.0.1:8788${path}`, {
        method,
        headers,
        ...(payload === undefined ? {} : { body: JSON.stringify(payload) })
      }), env);
    };
    const missingToken = await worker.fetch(new Request('http://127.0.0.1:8788/api/organizations', {
      headers: { origin: 'http://127.0.0.1:5173' }
    }), env);
    assert.equal(missingToken.status, 401);
    assert.equal(missingToken.headers.get('access-control-allow-origin'), 'http://127.0.0.1:5173');
    const organizationsResponse = await worker.fetch(new Request('http://127.0.0.1:8788/api/organizations', {
      headers: { authorization: `Bearer ${token}` }
    }), env);
    assert.equal(organizationsResponse.status, 200);
    assert.ok((await organizationsResponse.text()).includes(organization.id));
    const newUserToken = signedSession('user_api_signup', keys.privateKey);
    const createOrganization = await worker.fetch(new Request('http://127.0.0.1:8788/api/organizations', {
      method: 'POST',
      headers: { authorization: `Bearer ${newUserToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'API workspace' })
    }), env);
    assert.equal(createOrganization.status, 201);
    assert.equal((await createOrganization.json() as { organization: { role: string } }).organization.role, 'owner');
    const crossTenantRead = await apiRequest(
      `/api/organizations/${encodeURIComponent(otherOrganization.id)}/drafts`, token
    );
    assert.equal(crossTenantRead.status, 404);
    const apiDraftResponse = await apiRequest(`/api/organizations/${organization.id}/drafts`, token, 'POST',
      { title: 'API draft', body: 'Protected route draft' });
    assert.equal(apiDraftResponse.status, 201);
    const apiDraft = (await apiDraftResponse.json() as { draft: { id: string; version: number } }).draft;
    const memberToken = signedSession('user_member', keys.privateKey);
    const deniedDraftWrite = await apiRequest(`/api/organizations/${organization.id}/drafts`, memberToken, 'POST',
      { title: 'Denied', body: 'Member cannot create' });
    assert.equal(deniedDraftWrite.status, 404);
    const patchDraft = await apiRequest(
      `/api/organizations/${organization.id}/drafts/${encodeURIComponent(apiDraft.id)}`, token, 'PATCH',
      { title: 'Updated API draft', body: 'Version two', version: apiDraft.version });
    assert.equal(patchDraft.status, 200);
    const deleteDraft = await apiRequest(
      `/api/organizations/${organization.id}/drafts/${encodeURIComponent(apiDraft.id)}`, token, 'DELETE',
      { version: 2 });
    assert.equal(deleteDraft.status, 200);

    const client = new Client({ name: 'tenant-isolation-test', version: '0.1.0' });
    try {
      await client.connect(new StreamableHTTPClientTransport(new URL('http://127.0.0.1:8788/mcp'), {
        requestInit: { headers: { authorization: `Bearer ${token}` } },
        fetch: (input, init) => worker.fetch(new Request(input, init), env)
      }));
      const allowed = await client.callTool({
        name: 'connections_list', arguments: { organizationId: organization.id }
      });
      assert.equal(allowed.isError, undefined);
      assert.match(JSON.stringify(allowed), /sample-linkedin/);
      const denied = await client.callTool({
        name: 'connections_list', arguments: { organizationId: otherOrganization.id }
      });
      assert.equal(denied.isError, true);
      assert.doesNotMatch(JSON.stringify(denied), new RegExp(otherOrganization.id));
    } finally {
      await client.close();
    }

    const draft = await owner.createDraft(organization.id, { title: 'Launch', body: 'A draft for review' });
    assert.equal((await admin.createDraft(organization.id, { title: 'Admin draft', body: 'Authorized' })).version, 1);
    await assert.rejects(admin.setMember(organization.id, 'user_member', 'admin'), /Resource unavailable/);
    assert.equal((await member.principal(organization.id)).role, 'editor');
    authorize(await member.principal(organization.id), organization.id, 'posts:preview');
    assert.ok((await member.audits(organization.id)).some(event => event.action === 'draft.created'));
    await assert.rejects(member.createDraft(organization.id, { title: 'No', body: 'Not allowed' }),
      /Resource unavailable/);
    await assert.rejects(member.updateDraft(organization.id, draft.id,
      { title: 'No', body: 'Not allowed' }, draft.version), /Resource unavailable/);
    await assert.rejects(member.deleteDraft(organization.id, draft.id, draft.version), /Resource unavailable/);

    await assert.rejects(owner.drafts(otherOrganization.id), /Resource unavailable/);
    await assert.rejects(owner.draft(otherOrganization.id, draft.id), /Resource unavailable/);
    await assert.rejects(owner.updateDraft(otherOrganization.id, draft.id,
      { title: 'Forged', body: 'Cross tenant' }, 1), /Resource unavailable/);
    await assert.rejects(owner.deleteDraft(otherOrganization.id, draft.id, 1), /Resource unavailable/);

    const beforeAudit = await owner.audits(organization.id);
    await assert.rejects(owner.updateDraft(organization.id, draft.id,
      { title: 'Stale', body: 'Wrong version' }, 99), /Resource unavailable/);
    assert.equal((await owner.audits(organization.id)).length, beforeAudit.length);

    await db.prepare(`CREATE TRIGGER fail_draft_update_audit BEFORE INSERT ON audit_events
      WHEN NEW.action='draft.updated' BEGIN SELECT RAISE(ABORT,'synthetic audit failure'); END`).run();
    await assert.rejects(owner.updateDraft(organization.id, draft.id,
      { title: 'Must roll back', body: 'Audit insert will fail' }, draft.version));
    const unchanged = await owner.draft(organization.id, draft.id);
    assert.equal(unchanged.version, draft.version);
    assert.equal(unchanged.title, draft.title);
    await db.prepare('DROP TRIGGER fail_draft_update_audit').run();

    const updated = await owner.updateDraft(organization.id, draft.id,
      { title: 'Updated', body: 'Version two' }, draft.version);
    assert.equal(updated.version, 2);
    await owner.deleteDraft(organization.id, draft.id, updated.version);
    await assert.rejects(owner.draft(organization.id, draft.id), /Resource unavailable/);

    await assert.rejects(owner.setMember(organization.id, 'user_owner', 'admin'), /Resource unavailable/);
    await assert.rejects(owner.removeMember(organization.id, 'user_owner'), /Resource unavailable/);
    await assert.rejects(db.prepare(`UPDATE organization_memberships SET role='admin'
      WHERE organization_id=? AND user_id='user_owner'`).bind(organization.id).run());
    await assert.rejects(db.prepare(`DELETE FROM organization_memberships
      WHERE organization_id=? AND user_id='user_owner'`).bind(organization.id).run());

    await owner.removeMember(organization.id, 'user_member');
    await assert.rejects(member.drafts(organization.id), /Resource unavailable/);
    assert.equal((await owner.members(organization.id)).find(row => row.user_id === 'user_member')?.status, 'removed');

    await assert.rejects(db.prepare(`INSERT INTO content_drafts
      (organization_id,id,title,body,created_by) VALUES (?,?,?,?,?)`)
      .bind(organization.id, 'foreign-draft', 'Invalid', 'Tenant mismatch', 'user_other_owner').run());

    const audits = await owner.audits(organization.id);
    assert.ok(audits.some(event => event.action === 'draft.created' && event.resource_id === draft.id));
    assert.ok(audits.some(event => event.action === 'draft.updated' && event.resource_id === draft.id));
    assert.ok(audits.some(event => event.action === 'draft.deleted' && event.resource_id === draft.id));
    assert.ok(audits.some(event => event.action === 'membership.removed' && event.resource_id === 'user_member'));
  } finally {
    await miniflare.dispose();
  }
});

test('D1 validates user data and organization membership lifecycle', async () => {
  const { miniflare, db } = await setup();
  try {
    const owner = new Store(db, identity('user_owner'));
    await owner.registerSelf();
    await assert.rejects(owner.createOrganization('  '), /Invalid organization name/);
    const organization = await owner.createOrganization('Workspace');
    await assert.rejects(owner.createDraft(organization.id, { title: ' ', body: 'text' }), /Invalid draft/);
    await assert.rejects(owner.createDraft(organization.id, { title: 'Title', body: ' ' }), /Invalid draft/);
    await assert.rejects(owner.createDraft(organization.id, { title: 'Title', body: 'x'.repeat(2201) }),
      /Invalid draft/);
  } finally {
    await miniflare.dispose();
  }
});
