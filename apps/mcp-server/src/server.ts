import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { Principal } from '@aiwebc/security';
import { listConnections, listMockConnections, previewPost, previewSchema } from '@aiwebc/integrations';
import { Store } from '@aiwebc/data';
import type { Identity } from '@aiwebc/identity';
import type { D1Database } from '@cloudflare/workers-types';

export function createHandler(principal: Principal) {
  return createMcpHandler(() => {
    const server = new McpServer({ name: 'webc-agent-local', version: '0.1.0' });
    server.registerTool('connections_list', {
      description: 'List synthetic connections owned by the local demo tenant.',
      inputSchema: z.strictObject({}),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
    }, async () => ({
      content: [{ type: 'text', text: JSON.stringify(listConnections(principal)) }]
    }));
    server.registerTool('posts_preview', {
      description: 'Validate and preview text locally. Does not publish or contact a provider.',
      inputSchema: previewSchema,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
    }, async (input) => ({
      content: [{ type: 'text', text: JSON.stringify(previewPost(principal, input)) }]
    }));
    return server;
  });
}

export function createAuthenticatedHandler(identity: Identity, db: D1Database) {
  return createMcpHandler(() => {
    const server = new McpServer({ name: 'webc-agent-local', version: '0.1.0' });
    const organizationInput = z.strictObject({ organizationId: z.string().min(1).max(200) });
    server.registerTool('connections_list', {
      description: 'List synthetic connections for an actively authorized organization.',
      inputSchema: organizationInput,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
    }, async ({ organizationId }) => {
      const principal = await new Store(db, identity).principal(organizationId);
      return { content: [{ type: 'text', text: JSON.stringify(listMockConnections(principal)) }] };
    });
    server.registerTool('posts_preview', {
      description: 'Validate and preview text for an actively authorized organization. Does not publish.',
      inputSchema: z.strictObject({
        organizationId: z.string().min(1).max(200),
        ...previewSchema.shape
      }),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
    }, async ({ organizationId, provider, text }) => {
      const principal = await new Store(db, identity).principal(organizationId);
      return { content: [{ type: 'text', text: JSON.stringify(previewPost(principal, { provider, text })) }] };
    });
    return server;
  });
}
