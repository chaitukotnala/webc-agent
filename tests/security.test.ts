import { test } from 'node:test';
import assert from 'node:assert/strict';
import { authorize, localPrincipal, MockOAuthTransactions } from '@aiwebc/security';
import { listConnections, previewPost } from '@aiwebc/integrations';
import { createToolBroker, executeCode } from '@aiwebc/code-mode';

test('resource authorization rejects cross-tenant access and missing scopes', () => {
  const principal = localPrincipal();
  assert.throws(() => authorize(principal, 'other-tenant', 'connections:read'), /Access denied/);
  assert.throws(() => listConnections({ ...principal, scopes: [] }), /Access denied/);
  assert.throws(() => previewPost({ ...principal, role: 'viewer' }, { provider: 'linkedin', text: 'hi' }), /Access denied/);
});
test('connections do not reveal other tenant rows or tenant IDs', () => {
  const result = listConnections(localPrincipal());
  assert.equal(result.length, 2);
  assert.doesNotMatch(JSON.stringify(result), /other-tenant|tenantId/);
});
test('preview rejects tenant injection and invalid text; publishing always fails closed', () => {
  const principal = localPrincipal();
  assert.throws(() => previewPost(principal, { provider: 'linkedin', text: 'hi', tenantId: 'other' }));
  assert.throws(() => previewPost(principal, { provider: 'linkedin', text: ' ' }));
  assert.throws(() => previewPost(principal, { provider: 'instagram', text: 'x'.repeat(2201) }));
  assert.equal(previewPost(principal, { provider: 'instagram', text: ' hello ' }).status, 'not-published');
  assert.throws(() => authorize({ ...principal, role: 'admin', scopes: ['posts:publish'] }, principal.tenantId, 'posts:publish'));
});
test('OAuth transaction fixture binds tenant, user, provider, redirect, expiry and one-time use', () => {
  const store = new MockOAuthTransactions();
  const principal = localPrincipal();
  const item = { state: 'synthetic-state', subject: principal.subject, tenantId: principal.tenantId,
    provider: 'linkedin' as const, redirectUri: 'https://app.example.test/oauth/linkedin/callback', expiresAt: 100 };
  store.save(item);
  assert.throws(() => store.save(item));
  assert.throws(() => store.consume('unknown', principal, 'linkedin', item.redirectUri, 0));
  assert.throws(() => store.consume(item.state, { ...principal, tenantId: 'other' }, 'linkedin', item.redirectUri, 0));
  assert.throws(() => store.consume(item.state, { ...principal, subject: 'other' }, 'linkedin', item.redirectUri, 0));
  assert.throws(() => store.consume(item.state, principal, 'instagram', item.redirectUri, 0));
  assert.throws(() => store.consume(item.state, principal, 'linkedin', 'https://evil.example', 0));
  assert.throws(() => store.consume(item.state, principal, 'linkedin', item.redirectUri, 100));
  assert.equal(store.consume(item.state, principal, 'linkedin', item.redirectUri, 99).tenantId, principal.tenantId);
  assert.throws(() => store.consume(item.state, principal, 'linkedin', item.redirectUri, 99));
});
test('Code Mode is disabled and broker rejects unknown capabilities and exhausted budgets', async () => {
  await assert.rejects(executeCode('return 1'), /disabled/);
  const broker = createToolBroker(localPrincipal(), 2);
  await assert.rejects(broker('posts_publish', {}), /not allowed/);
  assert.ok(await broker('connections_list', {}));
  await assert.rejects(broker('connections_list', {}), /budget/);
  await assert.rejects(createToolBroker(localPrincipal())('connections_list', { tenantId: 'other' }), /empty input/);
  assert.throws(() => createToolBroker(localPrincipal(), Number.NaN));
});
test('broker snapshots host permissions and enforces every call', async () => {
  const scopes: ('connections:read' | 'posts:preview')[] = ['connections:read'];
  const principal = { ...localPrincipal(), scopes };
  const broker = createToolBroker(principal);
  scopes.push('posts:preview');
  await assert.rejects(broker('posts_preview', { provider: 'linkedin', text: 'hello' }), /Access denied/);
});
