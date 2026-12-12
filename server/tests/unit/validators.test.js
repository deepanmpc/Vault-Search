// Pure schema tests: a request either has the clean shape the controller expects,
// or it never reaches the controller. No database, no HTTP, no queue.
import { describe, expect, it } from 'vitest';
import {
  createMemberSchema,
  loginSchema,
  registerSchema,
} from '../../src/validators/auth.schemas.js';
import {
  createNoteSchema,
  listQuerySchema,
  patchAssetSchema,
  uploadMetaSchema,
} from '../../src/validators/asset.schemas.js';
import {
  MAX_TAGS,
  normalizeTags,
  objectIdSchema,
  tagsSchema,
} from '../../src/validators/common.js';
import { searchQuerySchema } from '../../src/validators/search.schemas.js';

describe('normalizeTags', () => {
  it.each([undefined, null, ''])('returns [] for %s', (raw) => {
    expect(normalizeTags(raw)).toEqual([]);
  });

  it('splits, trims, lower-cases and de-duplicates a comma string', () => {
    expect(normalizeTags(' Finance ,finance, Q3 ,')).toEqual(['finance', 'q3']);
  });

  it('does the same for an array and keeps first-seen order', () => {
    expect(normalizeTags(['B', ' a ', 'b'])).toEqual(['b', 'a']);
  });

  it('drops empty entries', () => {
    expect(normalizeTags(['', '  '])).toEqual([]);
  });
});

describe('tagsSchema', () => {
  it('stays undefined when absent, so an empty PATCH can be rejected', () => {
    expect(tagsSchema.safeParse(undefined).success).toBe(true);
    expect(tagsSchema.safeParse(undefined).data).toBeUndefined();
  });

  it('normalises through the schema', () => {
    expect(tagsSchema.parse('One, TWO, one')).toEqual(['one', 'two']);
  });

  it(`rejects more than ${MAX_TAGS} tags`, () => {
    const tags = Array.from({ length: MAX_TAGS + 1 }, (_, index) => `t${index}`).join(',');
    expect(tagsSchema.safeParse(tags).success).toBe(false);
  });

  it('rejects a tag longer than 30 characters', () => {
    expect(tagsSchema.safeParse('x'.repeat(31)).success).toBe(false);
    expect(tagsSchema.safeParse('x'.repeat(30)).success).toBe(true);
  });
});

describe('objectIdSchema', () => {
  it.each(['000000000000000000000000', 'a'.repeat(24), 'ABCDEF0123456789abcdef01'])(
    'accepts %s',
    (value) => {
      expect(objectIdSchema.safeParse(value).success).toBe(true);
    },
  );

  it.each(['xyz', 'a'.repeat(23), 'a'.repeat(25), 'g'.repeat(24), ''])('rejects %s', (value) => {
    expect(objectIdSchema.safeParse(value).success).toBe(false);
  });
});

describe('auth and team schemas', () => {
  const good = { orgName: 'Acme', name: 'Ada', email: 'A@Example.COM', password: 'Password1' };

  it('lower-cases the email and trims the names', () => {
    const parsed = registerSchema.parse({ ...good, orgName: ' Acme ', name: ' Ada ' });
    expect(parsed.email).toBe('a@example.com');
    expect(parsed.orgName).toBe('Acme');
    expect(parsed.name).toBe('Ada');
  });

  it.each([
    ['a password with no digit', { password: 'PasswordX' }],
    ['a password with no letter', { password: '12345678' }],
    ['a 7-character password', { password: 'Pass1ab' }],
    ['a 1-character name', { name: 'A' }],
    ['a 1-character org name', { orgName: 'A' }],
    ['a bad email', { email: 'not-an-email' }],
  ])('rejects %s', (_label, patch) => {
    expect(registerSchema.safeParse({ ...good, ...patch }).success).toBe(false);
  });

  it('accepts an exactly 8-character password with a letter and a digit', () => {
    expect(registerSchema.safeParse({ ...good, password: 'Passw0rd' }).success).toBe(true);
  });

  it('login asks only for a non-empty password, not for strength', () => {
    expect(loginSchema.safeParse({ email: 'a@b.co', password: 'x' }).success).toBe(true);
    expect(loginSchema.safeParse({ email: 'a@b.co', password: '' }).success).toBe(false);
  });

  it('defaults a new member to the member role and rejects other roles', () => {
    const body = { name: 'Mel', email: 'm@example.com', password: 'Password1' };
    expect(createMemberSchema.parse(body).role).toBe('member');
    expect(createMemberSchema.safeParse({ ...body, role: 'owner' }).success).toBe(false);
  });
});

describe('asset schemas', () => {
  it('upload metadata is all optional, but a blank title is rejected', () => {
    expect(uploadMetaSchema.safeParse({}).success).toBe(true);
    expect(uploadMetaSchema.safeParse({ title: '   ' }).success).toBe(false);
    expect(uploadMetaSchema.safeParse({ description: 'x'.repeat(1001) }).success).toBe(false);
  });

  it('a note needs a title and a body, and the body is capped at 20,000', () => {
    expect(createNoteSchema.safeParse({ title: 'T', content: 'x'.repeat(20000) }).success).toBe(
      true,
    );
    expect(createNoteSchema.safeParse({ title: 'T', content: 'x'.repeat(20001) }).success).toBe(
      false,
    );
    expect(createNoteSchema.safeParse({ title: 'T' }).success).toBe(false);
    expect(createNoteSchema.safeParse({ content: 'body' }).success).toBe(false);
  });

  it('listing defaults page and limit, and enforces the bounds', () => {
    expect(listQuerySchema.parse({})).toMatchObject({ page: 1, limit: 20 });
    expect(listQuerySchema.parse({ page: '2', limit: '50' })).toMatchObject({ page: 2, limit: 50 });
    for (const bad of [
      { limit: '0' },
      { limit: '51' },
      { limit: 'abc' },
      { page: '0' },
      { page: '1.5' },
      { type: 'video' },
    ]) {
      expect(listQuerySchema.safeParse(bad).success).toBe(false);
    }
  });

  it('a PATCH must change at least one field', () => {
    expect(patchAssetSchema.safeParse({}).success).toBe(false);
    expect(patchAssetSchema.safeParse({ description: '' }).success).toBe(true);
    expect(patchAssetSchema.safeParse({ tags: 'a' }).success).toBe(true);
  });
});

describe('search schema boundaries', () => {
  it.each([1, 300])('accepts a %i-character query', (length) => {
    expect(searchQuerySchema.safeParse({ q: 'x'.repeat(length) }).success).toBe(true);
  });

  it.each(['', '   ', 'x'.repeat(301)])('rejects a bad query of length %i', (q) => {
    expect(searchQuerySchema.safeParse({ q }).success).toBe(false);
  });

  it('defaults and bounds the limit, and normalises tags', () => {
    expect(searchQuerySchema.parse({ q: 'x' })).toMatchObject({ limit: 20 });
    expect(searchQuerySchema.parse({ q: 'x', tags: 'A,a' }).tags).toEqual(['a']);
    expect(searchQuerySchema.safeParse({ q: 'x', limit: 'abc' }).success).toBe(false);
  });
});
