// Query schemas for search. q is required; filters are optional and normalised.
import { z } from 'zod';
import { DEFAULT_LIMIT, MAX_LIMIT } from '../config/searchConfig.js';
import { tagsSchema } from './common.js';

const limit = z.coerce.number().int().min(1).max(MAX_LIMIT).default(DEFAULT_LIMIT);

export const searchQuerySchema = z.object({
  q: z.string().trim().min(1, 'Search text is required').max(300),
  type: z.enum(['image', 'document', 'note']).optional(),
  tags: tagsSchema,
  limit,
});

export const similarQuerySchema = z.object({ limit });

export const searchAssetParamsSchema = z.object({
  assetId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid id'),
});
