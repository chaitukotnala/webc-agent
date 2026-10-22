import type { Principal } from '@aiwebc/security';
import { listConnections, previewPost } from '@aiwebc/integrations';

/** Shared policy entry point for a future sandbox RPC bridge. No arbitrary dispatch. */
export function createToolBroker(principal: Principal, maximumCalls = 5) {
  if (!Number.isSafeInteger(maximumCalls) || maximumCalls < 1 || maximumCalls > 20)
    throw new Error('Invalid call budget');
  // Snapshot host-owned context. Never let later caller mutation alter capabilities.
  const context: Principal = Object.freeze({ ...principal, scopes: Object.freeze([...principal.scopes]) });
  let calls = 0;
  return async (name: string, input: unknown): Promise<unknown> => {
    calls += 1;
    if (calls > maximumCalls) throw new Error('Tool budget exceeded');
    switch (name) {
      case 'connections_list':
        if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length)
          throw new Error('Expected empty input');
        return listConnections(context);
      case 'posts_preview': return previewPost(context, input);
      default: throw new Error('Tool not allowed');
    }
  };
}
/** A disabled extension point, deliberately not an in-process JS sandbox. */
export async function executeCode(_source: string): Promise<never> {
  throw new Error('Code Mode is disabled; sandbox acceptance gates have not been met');
}
