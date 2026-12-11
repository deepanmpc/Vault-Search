// Shared zod pieces used by more than one route module.
import { z } from 'zod';

export const MAX_TAGS = 10;
export const MAX_TAG_LENGTH = 30;

// Route params carry ids as strings; this rejects anything that is not a 24-char hex ObjectId.
export const objectIdSchema = z
  .string()
  .regex(/^[0-9a-fA-F]{24}$/, 'Invalid id');

// Tags arrive as a comma string (forms) or an array (JSON). Store one clean shape.
export function normalizeTags(raw) {
  if (raw === undefined || raw === null || raw === '') return [];

  const list = Array.isArray(raw) ? raw : String(raw).split(',');

  const seen = new Set();
  for (const item of list) {
    const tag = String(item).trim().toLowerCase();
    if (tag) seen.add(tag);
  }
  return [...seen];
}

// .optional() comes last on purpose: a transform before it would turn a missing
// field into [] and make "at least one field" checks impossible.
export const tagsSchema = z
  .union([z.string(), z.array(z.string())])
  .transform((value) => normalizeTags(value))
  .refine((tags) => tags.length <= MAX_TAGS, { message: `At most ${MAX_TAGS} tags` })
  .refine((tags) => tags.every((tag) => tag.length <= MAX_TAG_LENGTH), {
    message: `Each tag must be at most ${MAX_TAG_LENGTH} characters`,
  })
  .optional();
