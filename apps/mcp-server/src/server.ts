import { createMcpHandler, McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import type { Principal } from '@aiwebc/security';
import { listConnections, previewPost, previewSchema } from '@aiwebc/integrations';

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
