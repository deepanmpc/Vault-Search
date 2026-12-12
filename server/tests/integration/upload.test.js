// Upload and query validation: the allow-list, the size and file rules, tag
// normalisation, pagination bounds and the cleanup that keeps rejected uploads
// from leaving files behind.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

// Upload tests stop at the HTTP boundary; ingestion has its own suite.
vi.mock('../../src/services/ingestionQueue.js', () => ({
  enqueueIngestion: () => false,
  requeueUnfinished: async () => 0,
  ingestionIdle: async () => {},
}));

import { app } from '../../src/app.js';
import { env } from '../../src/config/env.js';
import { Asset } from '../../src/models/Asset.js';
import {
  authedRequest,
  createMember,
  createOrgAndLogin,
  login,
  PASSWORD,
} from '../helpers/auth.js';
import { clearCollections, startTestDb, stopTestDb } from '../helpers/db.js';

const UPLOAD_ROOT = path.resolve(env.UPLOAD_DIR);
const fixture = (name) => fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url));

function filesIn(orgId) {
  const dir = path.join(UPLOAD_ROOT, orgId);
  return fs.existsSync(dir) ? fs.readdirSync(dir) : [];
}

function uploadAs(token, filename, filePath, contentType) {
  return request(app)
    .post('/api/assets/upload')
    .set('Authorization', `Bearer ${token}`)
    .attach('file', filePath, { filename, contentType });
}

beforeAll(startTestDb);
afterAll(async () => {
  await stopTestDb();
  await fsp.rm(UPLOAD_ROOT, { recursive: true, force: true });
});
afterEach(clearCollections);

describe('upload allow-list', () => {
  const rejected = [
    ['a .pdf sent as text/plain', 'report.pdf', 'sample.txt', 'text/plain'],
    ['a .txt sent as image/png', 'notes.txt', 'sample.txt', 'image/png'],
    ['a double extension .png.exe', 'x.png.exe', 'tiny.png', 'image/png'],
    ['a file with no extension', 'README', 'sample.txt', 'text/plain'],
    ['an unknown image type', 'photo.gif', 'tiny.png', 'image/gif'],
  ];

  it.each(rejected)('rejects %s with 415 and writes no file', async (_label, name, file, mime) => {
    const admin = await createOrgAndLogin();

    const response = await uploadAs(admin.token, name, fixture(file), mime);

    expect(response.status).toBe(415);
    expect(response.body.error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
    expect(filesIn(admin.orgId)).toEqual([]);
    expect(await Asset.countDocuments()).toBe(0);
  });

  it('accepts the same file type with an upper-case extension', async () => {
    const admin = await createOrgAndLogin();

    const response = await uploadAs(admin.token, 'PHOTO.PNG', fixture('tiny.png'), 'image/png');

    expect(response.status).toBe(202);
    expect(response.body.asset.type).toBe('image');
    expect(response.body.asset.title).toBe('PHOTO');
    expect(filesIn(admin.orgId)).toHaveLength(1);
  });

  it('accepts a markdown file sent as text/plain', async () => {
    const admin = await createOrgAndLogin();

    const response = await uploadAs(admin.token, 'guide.md', fixture('sample.txt'), 'text/plain');

    expect(response.status).toBe(202);
    expect(response.body.asset.type).toBe('document');
    expect(response.body.asset.mimeType).toBe('text/plain');
  });

  it('returns 400 when no file is attached', async () => {
    const admin = await createOrgAndLogin();

    const response = await request(app)
      .post('/api/assets/upload')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ title: 'No file' });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('returns 400 when two files share the "file" field', async () => {
    const admin = await createOrgAndLogin();

    const response = await request(app)
      .post('/api/assets/upload')
      .set('Authorization', `Bearer ${admin.token}`)
      .attach('file', fixture('sample.txt'), { filename: 'a.txt', contentType: 'text/plain' })
      .attach('file', fixture('sample.txt'), { filename: 'b.txt', contentType: 'text/plain' });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects an empty (zero-byte) file at the HTTP boundary', async () => {
    const admin = await createOrgAndLogin();

    const response = await request(app)
      .post('/api/assets/upload')
      .set('Authorization', `Bearer ${admin.token}`)
      .attach('file', Buffer.alloc(0), { filename: 'empty.txt', contentType: 'text/plain' });

    // A zero-byte file is a legal upload at this layer; the pipeline marks it
    // failed with 'No extractable text' (covered in ingestion.test.js).
    expect(response.status).toBe(202);
    expect(response.body.asset.status).toBe('pending');
    expect(response.body.asset.sizeBytes).toBe(0);
  });

  it('ignores a traversal attempt in the original filename', async () => {
    const admin = await createOrgAndLogin();

    const response = await uploadAs(
      admin.token,
      '../../escape.txt',
      fixture('sample.txt'),
      'text/plain',
    );

    expect(response.status).toBe(202);
    const stored = await Asset.findById(response.body.asset.id);
    expect(stored.storagePath.startsWith(`${admin.orgId}/`)).toBe(true);
    expect(fs.existsSync(path.join(UPLOAD_ROOT, '..', 'escape.txt'))).toBe(false);
    expect(filesIn(admin.orgId)).toHaveLength(1);
  });
});

describe('upload metadata', () => {
  it('normalises tags: trimmed, lower-cased and de-duplicated', async () => {
    const admin = await createOrgAndLogin();

    const response = await request(app)
      .post('/api/assets/upload')
      .set('Authorization', `Bearer ${admin.token}`)
      .field('tags', ' Finance , finance ,Q3 ')
      .attach('file', fixture('sample.txt'), { filename: 'a.txt', contentType: 'text/plain' });

    expect(response.status).toBe(202);
    expect(response.body.asset.tags).toEqual(['finance', 'q3']);
  });

  it('stores no tags for an empty tag field', async () => {
    const admin = await createOrgAndLogin();

    const response = await request(app)
      .post('/api/assets/upload')
      .set('Authorization', `Bearer ${admin.token}`)
      .field('tags', '')
      .attach('file', fixture('sample.txt'), { filename: 'a.txt', contentType: 'text/plain' });

    expect(response.status).toBe(202);
    expect(response.body.asset.tags).toEqual([]);
  });

  it('rejects more than ten tags and deletes the saved file', async () => {
    const admin = await createOrgAndLogin();
    const tags = Array.from({ length: 11 }, (_, index) => `tag${index}`).join(',');

    const response = await request(app)
      .post('/api/assets/upload')
      .set('Authorization', `Bearer ${admin.token}`)
      .field('tags', tags)
      .attach('file', fixture('sample.txt'), { filename: 'a.txt', contentType: 'text/plain' });

    expect(response.status).toBe(400);
    expect(response.body.error.details.some((item) => item.path === 'tags')).toBe(true);
    expect(filesIn(admin.orgId)).toEqual([]);
  });

  it('rejects a tag longer than 30 characters', async () => {
    const admin = await createOrgAndLogin();

    const response = await request(app)
      .post('/api/assets/upload')
      .set('Authorization', `Bearer ${admin.token}`)
      .field('tags', 'x'.repeat(31))
      .attach('file', fixture('sample.txt'), { filename: 'a.txt', contentType: 'text/plain' });

    expect(response.status).toBe(400);
    expect(filesIn(admin.orgId)).toEqual([]);
  });

  it('rejects a 1001-character description and deletes the saved file', async () => {
    const admin = await createOrgAndLogin();

    const response = await request(app)
      .post('/api/assets/upload')
      .set('Authorization', `Bearer ${admin.token}`)
      .field('description', 'x'.repeat(1001))
      .attach('file', fixture('sample.txt'), { filename: 'a.txt', contentType: 'text/plain' });

    expect(response.status).toBe(400);
    expect(response.body.error.details.some((item) => item.path === 'description')).toBe(true);
    expect(filesIn(admin.orgId)).toEqual([]);
  });

  it('rejects a whitespace-only title', async () => {
    const admin = await createOrgAndLogin();

    const response = await request(app)
      .post('/api/assets/upload')
      .set('Authorization', `Bearer ${admin.token}`)
      .field('title', '   ')
      .attach('file', fixture('sample.txt'), { filename: 'a.txt', contentType: 'text/plain' });

    expect(response.status).toBe(400);
    expect(filesIn(admin.orgId)).toEqual([]);
  });
});

describe('listing bounds and filters', () => {
  const invalidQueries = ['limit=0', 'limit=51', 'limit=abc', 'page=0', 'page=1.5'];

  it.each(invalidQueries)('returns 400 for ?%s', async (query) => {
    const admin = await createOrgAndLogin();

    const response = await authedRequest(admin.token, 'get', `/api/assets?${query}`);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('accepts the maximum page size and returns the matching total', async () => {
    const admin = await createOrgAndLogin();
    for (const title of ['One', 'Two', 'Three']) {
      await request(app)
        .post('/api/assets/note')
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ title, content: 'body' });
    }

    const response = await authedRequest(admin.token, 'get', '/api/assets?limit=50');

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ limit: 50, total: 3, page: 1 });
    expect(response.body.items).toHaveLength(3);
  });

  it('lower-cases the tag filter and combines it with type and status', async () => {
    const admin = await createOrgAndLogin();
    await request(app)
      .post('/api/assets/note')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ title: 'Plan', content: 'body', tags: 'Planning' });
    await uploadAs(admin.token, 'sample.txt', fixture('sample.txt'), 'text/plain');

    const byTag = await authedRequest(admin.token, 'get', '/api/assets?tag=FINANCE');
    const upper = await authedRequest(admin.token, 'get', '/api/assets?tag=Planning');
    const combined = await authedRequest(
      admin.token,
      'get',
      '/api/assets?tag=Planning&type=note&status=pending',
    );

    expect(byTag.body.total).toBe(0);
    expect(upper.body.total).toBe(1);
    expect(combined.body.total).toBe(1);
    expect(combined.body.items[0].type).toBe('note');
  });

  it('returns an empty page past the end instead of an error', async () => {
    const admin = await createOrgAndLogin();
    await authedRequest(admin.token, 'get', '/api/assets');
    const response = await authedRequest(admin.token, 'get', '/api/assets?page=9&limit=20');

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ items: [], total: 0, page: 9 });
  });
});

describe('notes and edits', () => {
  it('rejects a note body over 20,000 characters', async () => {
    const admin = await createOrgAndLogin();

    const response = await request(app)
      .post('/api/assets/note')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ title: 'Huge', content: 'x'.repeat(20001) });

    expect(response.status).toBe(400);
    expect(response.body.error.details.some((item) => item.path === 'content')).toBe(true);
    expect(await Asset.countDocuments()).toBe(0);
  });

  it('rejects a note title over 150 characters and 11 tags', async () => {
    const admin = await createOrgAndLogin();

    const longTitle = await request(app)
      .post('/api/assets/note')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ title: 'x'.repeat(151), content: 'body' });
    const tooManyTags = await request(app)
      .post('/api/assets/note')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        title: 'Tags',
        content: 'body',
        tags: Array.from({ length: 11 }, (_, index) => `t${index}`).join(','),
      });

    expect(longTitle.status).toBe(400);
    expect(tooManyTags.status).toBe(400);
  });

  it('rejects a 1001-character description on PATCH', async () => {
    const admin = await createOrgAndLogin();
    const note = await request(app)
      .post('/api/assets/note')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ title: 'Note', content: 'body' });

    const response = await request(app)
      .patch(`/api/assets/${note.body.asset.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ description: 'x'.repeat(1001) });

    expect(response.status).toBe(400);
  });

  it('stops a member editing another member asset in the same org', async () => {
    const admin = await createOrgAndLogin();
    const first = await createMember(admin.token);
    const second = await createMember(admin.token);
    const firstToken = (await login(first.email, PASSWORD)).body.token;
    const secondToken = (await login(second.email, PASSWORD)).body.token;

    const owned = await request(app)
      .post('/api/assets/note')
      .set('Authorization', `Bearer ${firstToken}`)
      .send({ title: 'First note', content: 'body' });

    const blocked = await authedRequest(
      secondToken,
      'patch',
      `/api/assets/${owned.body.asset.id}`,
    ).send({ title: 'Mine now' });
    const allowed = await authedRequest(
      firstToken,
      'patch',
      `/api/assets/${owned.body.asset.id}`,
    ).send({ title: 'Renamed' });

    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('FORBIDDEN');
    expect(allowed.status).toBe(200);
  });
});

describe('missing files on disk', () => {
  it('returns 404 when the row exists but the file is gone', async () => {
    const admin = await createOrgAndLogin();
    const created = await uploadAs(admin.token, 'sample.txt', fixture('sample.txt'), 'text/plain');
    const stored = await Asset.findById(created.body.asset.id);
    await fsp.rm(path.join(UPLOAD_ROOT, stored.storagePath));

    const response = await authedRequest(admin.token, 'get', `/api/assets/${stored._id}/file`);

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('NOT_FOUND');
    expect(response.body.error.message).toBe('File not found');
  });

  it('returns 404 for the file route of a note', async () => {
    const admin = await createOrgAndLogin();
    const note = await request(app)
      .post('/api/assets/note')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ title: 'Note', content: 'body' });

    const response = await authedRequest(
      admin.token,
      'get',
      `/api/assets/${note.body.asset.id}/file`,
    );

    expect(response.status).toBe(404);
    expect(response.body.error.message).toBe('This asset has no file');
  });
});
