// Request schemas for asset routes. Assets are created asynchronously, so these only
// validate metadata; ingestion is a separate concern.
import { z } from 'zod';
import { tagsSchema } from './common.js';

const title = z.string().trim().min(1, 'Title cannot be empty').max(150);
const description = z.string().trim().max(1000);

// Multipart fields arrive as strings; tagsSchema normalises the comma string.
export const uploadMetaSchema = z.object({
  title: title.optional(),
  description: description.optional(),
  tags: tagsSchema,
});

export const createNoteSchema = z.object({
  title: title.min(1, 'Title is required'),
  content: z.string().trim().min(1, 'Content is required').max(20000),
  tags: tagsSchema,
});

export const listQuerySchema = z.object({
  type: z.enum(['document', 'image', 'note']).optional(),
  status: z.enum(['pending', 'processing', 'ready', 'failed']).optional(),
  tag: z.string().trim().max(30).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const patchAssetSchema = z
  .object({
    title: title.optional(),
    description: description.optional(),
    tags: tagsSchema,
  })
  .refine(
    (value) =>
      value.title !== undefined || value.description !== undefined || value.tags !== undefined,
    {
      message: 'At least one of title, description or tags is required',
    },
  );

export const assetIdParamsSchema = z.object({
  id: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid id'),
});
