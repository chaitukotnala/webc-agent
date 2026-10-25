import { authorize, type Principal } from '@aiwebc/security';
import * as z from 'zod/v4';

export const previewSchema = z.strictObject({
  provider: z.enum(['linkedin', 'instagram']),
  text: z.string().trim().min(1).max(2200)
});
export type PreviewInput = z.infer<typeof previewSchema>;
export interface ConnectionSummary {
  readonly id: string;
  readonly tenantId: string;
  readonly provider: PreviewInput['provider'];
  readonly status: 'mock';
}
/** Fixture rows intentionally include another tenant to exercise isolation tests. */
const fixtures: readonly ConnectionSummary[] = [
  { id: 'demo-linkedin', tenantId: 'demo-tenant', provider: 'linkedin', status: 'mock' },
  { id: 'demo-instagram', tenantId: 'demo-tenant', provider: 'instagram', status: 'mock' },
  { id: 'other-tenant-private', tenantId: 'other-tenant', provider: 'linkedin', status: 'mock' }
];
export function listConnections(principal: Principal) {
  authorize(principal, principal.tenantId, 'connections:read');
  return fixtures.filter(row => row.tenantId === principal.tenantId)
    .map(({ id, provider, status }) => ({ id, provider, status }));
}
export function listMockConnections(principal: Principal) {
  authorize(principal, principal.tenantId, 'connections:read');
  return fixtures.filter(row => row.tenantId === 'demo-tenant')
    .map(({ provider, status }) => ({ id: `sample-${provider}`, provider, status }));
}
export function previewPost(principal: Principal, input: unknown) {
  authorize(principal, principal.tenantId, 'posts:preview');
  const parsed = previewSchema.parse(input);
  return { ...parsed, status: 'not-published', mode: 'local-mock' } as const;
}
/** Future adapters use connection IDs, never tokens provided by a model. */
export interface ProviderAdapter {
  readonly provider: PreviewInput['provider'];
  preview(principal: Principal, input: PreviewInput): ReturnType<typeof previewPost>;
}
export { MetaInstagramAdapter, INSTAGRAM_SCOPE, INSTAGRAM_PUBLISHING_SCOPES, INSTAGRAM_MIN_EXPIRES_IN, INSTAGRAM_MAX_EXPIRES_IN,
  InstagramProviderError, type InstagramConfig, type InstagramProfile, type InstagramReadAdapter,
  type InstagramPublishAdapter, type InstagramLongLivedToken, type InstagramAccountType,
  type InstagramPublishGrant, type InstagramPublishProfile } from './instagram.ts';
export {MetaInstagramPhotoAdapter,type PhotoProvider,type PhotoContext,type PhotoOutcome,type ContainerState} from './instagram-photo.ts';
export {
  MockContentGenerationAdapter,
  generationInputSchema,
  generationLanguages,
  generationTones,
  generationObjectives,
  generationLengths,
  type ContentGenerationAdapter,
  type GenerationInput,
  type GenerationOutput,
  type GenerationMetadata,
  type SuggestionVariant,
  type GenerationLanguage,
  type GenerationTone,
  type GenerationObjective,
  type GenerationLength
} from './content-generation.ts';
