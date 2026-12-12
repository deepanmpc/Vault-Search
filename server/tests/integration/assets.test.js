// Asset API: upload rules, notes, listing, editing, deletion and tenant isolation.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

// This suite covers HTTP and storage, not the worker. A no-op queue keeps the
// real embedding models out of these tests; ingestion has its own suite.
vi.mock('../../src/services/ingestionQueue.js', () => ({
  enqueueIngestion: () => false,
  requeueUnfinished: async () => 0,
  ingestionIdle: async () => {},
}));

import { app } from '../../src/app.js';
import { env } from '../../src/config/env.js';
import { Asset } from '../../src/models/Asset.js';
import { Embedding } from '../../src/models/Embedding.js';
import { createMember, login, PASSWORD, registerOrg } from '../helpers/auth.js';
import { clearCollections, startTestDb, stopTestDb } from '../helpers/db.js';

const UPLOAD_ROOT = path.resolve(env.UPLOAD_DIR);
const fixture = (name) => fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url));

function uploadAs(token, filename, filePath, contentType) {
  return request(app)
    .post('/api/assets/upload')
    .set('Authorization', `Bearer ${token}`)
    .attach('file', filePath, { filename, contentType });
}

function noteAs(token, body = {}) {
  return request(app)
    .post('/api/assets/note')
    .set('Authorization', `Bearer ${token}`)
    .send({ title: 'Meeting notes', content: 'We discussed the payment flow.', ...body });
}

function orgDir(orgId) {
  return path.join(UPLOAD_ROOT, orgId);
}

async function setupAdmin() {
  const response = await registerOrg();
  expect(response.status, JSON.stringify(response.body)).toBe(201);
  return {
    token: response.body.token,
    user: response.body.user,
    orgId: response.body.organization.id,
  };
}

beforeAll(startTestDb);
afterAll(async () => {
  await stopTestDb();
  await fsp.rm(UPLOAD_ROOT, { recursive: true, force: true });
});
afterEach(clearCollections);

describe('POST /api/assets/upload', () => {
  it('stores a txt document under uploads/<orgId>/<uuid>.txt with status pending', async () => {
    const admin = await setupAdmin();

    const response = await uploadAs(admin.token, 'sample.txt', fixture('sample.txt'), 'text/plain');

    expect(response.status).toBe(202);
    expect(response.body.asset).toMatchObject({
      type: 'document',
      title: 'sample',
      status: 'pending',
    });
    expect(response.body.asset.fileUrl).toBe(`/api/assets/${response.body.asset.id}/file`);
    expect(response.text).not.toContain('storagePath');

    const stored = await Asset.findById(response.body.asset.id);
    expect(stored.storagePath).toMatch(new RegExp(`^${admin.orgId}/[0-9a-f-]{36}\\.txt$`));
    expect(fs.existsSync(path.join(UPLOAD_ROOT, stored.storagePath))).toBe(true);

    // The file is only served by the authenticated route, never by a static path.
    const direct = await request(app).get(`/${stored.storagePath}`);
    expect(direct.status).toBe(404);
  });

  it('classifies a png as an image', async () => {
    const admin = await setupAdmin();
    const response = await uploadAs(admin.token, 'tiny.png', fixture('tiny.png'), 'image/png');

    expect(response.status).toBe(202);
    expect(response.body.asset.type).toBe('image');
    expect(response.body.asset.mimeType).toBe('image/png');
    expect(response.body.asset.title).toBe('tiny');
  });

  it('classifies a pdf as a document and accepts title, description and tags', async () => {
    const admin = await setupAdmin();
    const response = await request(app)
      .post('/api/assets/upload')
      .set('Authorization', `Bearer ${admin.token}`)
      .field('title', 'Quarterly report')
      .field('description', 'Numbers for Q3')
      .field('tags', 'Finance, Q3')
      .attach('file', fixture('sample.pdf'), {
        filename: 'report.pdf',
        contentType: 'application/pdf',
      });

    expect(response.status).toBe(202);
    expect(response.body.asset).toMatchObject({
      type: 'document',
      title: 'Quarterly report',
      description: 'Numbers for Q3',
      tags: ['finance', 'q3'],
    });
  });

  it('rejects an .exe with 415 and writes no file', async () => {
    const admin = await setupAdmin();

    const response = await uploadAs(
      admin.token,
      'evil.exe',
      fixture('sample.txt'),
      'application/x-msdownload',
    );

    expect(response.status).toBe(415);
    expect(response.body.error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
    expect(fs.existsSync(orgDir(admin.orgId))).toBe(false);
  });

  it('rejects a file over the size limit with 413 and writes no file', async () => {
    const admin = await setupAdmin();
    const tooBig = Buffer.alloc((env.MAX_FILE_MB + 1) * 1024 * 1024, 'a');

    const response = await request(app)
      .post('/api/assets/upload')
      .set('Authorization', `Bearer ${admin.token}`)
      .attach('file', tooBig, { filename: 'big.txt', contentType: 'text/plain' });

    expect(response.status).toBe(413);
    expect(response.body.error.code).toBe('PAYLOAD_TOO_LARGE');
    expect(fs.existsSync(orgDir(admin.orgId)) ? fs.readdirSync(orgDir(admin.orgId)) : []).toEqual(
      [],
    );
  });

  it('deletes the saved file when the metadata is invalid', async () => {
    const admin = await setupAdmin();

    const response = await request(app)
      .post('/api/assets/upload')
      .set('Authorization', `Bearer ${admin.token}`)
      .field('title', 'x'.repeat(151))
      .attach('file', fixture('sample.txt'), { filename: 'sample.txt', contentType: 'text/plain' });

    expect(response.status).toBe(400);
    expect(await Asset.countDocuments()).toBe(0);
    expect(fs.existsSync(orgDir(admin.orgId)) ? fs.readdirSync(orgDir(admin.orgId)) : []).toEqual(
      [],
    );
  });

  it('requires a token', async () => {
    // No attachment here: the auth check must reject before any body is read.
    const response = await request(app).post('/api/assets/upload');

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
  });
});

describe('POST /api/assets/note', () => {
  it('creates a pending note without exposing its content', async () => {
    const admin = await setupAdmin();

    const response = await noteAs(admin.token, { tags: 'Design, Plans' });

    expect(response.status).toBe(202);
    expect(response.body.asset).toMatchObject({
      type: 'note',
      title: 'Meeting notes',
      status: 'pending',
      tags: ['design', 'plans'],
      fileUrl: null,
    });
    expect(response.text).not.toContain('noteContent');
    expect(response.text).not.toContain('payment flow');
  });

  it('returns 400 when content is missing', async () => {
    const admin = await setupAdmin();

    const response = await request(app)
      .post('/api/assets/note')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ title: 'No body' });

    expect(response.status).toBe(400);
    expect(response.body.error.details.some((item) => item.path === 'content')).toBe(true);
  });
});

describe('GET /api/assets/:id', () => {
  it('returns the note body for a note, but not in list responses', async () => {
    const admin = await setupAdmin();
    const created = await noteAs(admin.token);

    const detail = await request(app)
      .get(`/api/assets/${created.body.asset.id}`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(detail.status).toBe(200);
    expect(detail.body.asset.noteContent).toBe('We discussed the payment flow.');

    const list = await request(app)
      .get('/api/assets')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(list.body.items[0]).not.toHaveProperty('noteContent');
  });

  it('does not add noteContent to a document detail', async () => {
    const admin = await setupAdmin();
    const created = await uploadAs(admin.token, 'sample.txt', fixture('sample.txt'), 'text/plain');

    const response = await request(app)
      .get(`/api/assets/${created.body.asset.id}`)
      .set('Authorization', `Bearer ${admin.token}`);

    expect(response.status).toBe(200);
    expect(response.body.asset).not.toHaveProperty('noteContent');
  });
});

describe('GET /api/assets', () => {
  it('lists the org assets with pagination and filters', async () => {
    const admin = await setupAdmin();
    await uploadAs(admin.token, 'sample.txt', fixture('sample.txt'), 'text/plain');
    await uploadAs(admin.token, 'tiny.png', fixture('tiny.png'), 'image/png');
    await noteAs(admin.token, { tags: 'planning' });

    const all = await request(app).get('/api/assets').set('Authorization', `Bearer ${admin.token}`);
    expect(all.status).toBe(200);
    expect(all.body).toMatchObject({ total: 3, page: 1, limit: 20 });
    expect(all.body.items).toHaveLength(3);

    const notes = await request(app)
      .get('/api/assets?type=note')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(notes.body.total).toBe(1);
    expect(notes.body.items[0].type).toBe('note');

    const tagged = await request(app)
      .get('/api/assets?tag=planning')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(tagged.body.total).toBe(1);

    const page2 = await request(app)
      .get('/api/assets?page=2&limit=2')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(page2.body).toMatchObject({ total: 3, page: 2, limit: 2 });
    expect(page2.body.items).toHaveLength(1);
  });

  it('rejects an invalid type filter', async () => {
    const admin = await setupAdmin();
    const response = await request(app)
      .get('/api/assets?type=video')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('PATCH /api/assets/:id', () => {
  it('updates metadata and normalises tags', async () => {
    const admin = await setupAdmin();
    const created = await noteAs(admin.token);

    const response = await request(app)
      .patch(`/api/assets/${created.body.asset.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ title: 'Renamed', tags: 'One, TWO' });

    expect(response.status).toBe(200);
    expect(response.body.asset).toMatchObject({ title: 'Renamed', tags: ['one', 'two'] });
  });

  it('rejects an empty patch body', async () => {
    const admin = await setupAdmin();
    const created = await noteAs(admin.token);

    const response = await request(app)
      .patch(`/api/assets/${created.body.asset.id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({});

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('GET /api/assets/:id/file', () => {
  it('streams a text file as an attachment', async () => {
    const admin = await setupAdmin();
    const created = await uploadAs(admin.token, 'sample.txt', fixture('sample.txt'), 'text/plain');

    const response = await request(app)
      .get(`/api/assets/${created.body.asset.id}/file`)
      .set('Authorization', `Bearer ${admin.token}`);

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toContain('text/plain');
    expect(response.headers['content-disposition']).toContain('attachment');
    expect(response.text).toContain('VaultSearch sample document');
  });

  it('streams an image inline and returns 404 when no thumbnail exists', async () => {
    const admin = await setupAdmin();
    const created = await uploadAs(admin.token, 'tiny.png', fixture('tiny.png'), 'image/png');

    const image = await request(app)
      .get(`/api/assets/${created.body.asset.id}/file`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(image.status).toBe(200);
    expect(image.headers['content-disposition']).toContain('inline');

    const thumbnail = await request(app)
      .get(`/api/assets/${created.body.asset.id}/thumbnail`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(thumbnail.status).toBe(404);
  });
});

describe('DELETE /api/assets/:id', () => {
  it('removes the asset, its file and its embeddings', async () => {
    const admin = await setupAdmin();
    const created = await uploadAs(admin.token, 'sample.txt', fixture('sample.txt'), 'text/plain');
    const stored = await Asset.findById(created.body.asset.id);
    const absolute = path.join(UPLOAD_ROOT, stored.storagePath);

    await Embedding.create({
      orgId: admin.orgId,
      assetId: stored._id,
      modality: 'text',
      model: 'test-model',
      dim: 3,
      text: 'sample chunk',
      vector: [0.1, 0.2, 0.3],
    });

    const response = await request(app)
      .delete(`/api/assets/${created.body.asset.id}`)
      .set('Authorization', `Bearer ${admin.token}`);

    expect(response.status).toBe(204);
    expect(await Asset.findById(created.body.asset.id)).toBeNull();
    expect(await Embedding.countDocuments({ assetId: stored._id })).toBe(0);
    expect(fs.existsSync(absolute)).toBe(false);
  });

  it('lets an admin delete a member asset but blocks a member from deleting another asset', async () => {
    const admin = await setupAdmin();
    const member = await createMember(admin.token);
    const memberLogin = await login(member.email, PASSWORD);
    const memberToken = memberLogin.body.token;

    const byMember = await uploadAs(memberToken, 'tiny.png', fixture('tiny.png'), 'image/png');
    const byAdmin = await uploadAs(admin.token, 'sample.txt', fixture('sample.txt'), 'text/plain');

    const blocked = await request(app)
      .delete(`/api/assets/${byAdmin.body.asset.id}`)
      .set('Authorization', `Bearer ${memberToken}`);
    expect(blocked.status).toBe(403);

    const allowed = await request(app)
      .delete(`/api/assets/${byMember.body.asset.id}`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(allowed.status).toBe(204);
  });
});

describe('tenant isolation', () => {
  it('gives org B a 404 for every access to an org A asset', async () => {
    const adminA = await setupAdmin();
    const adminB = await setupAdmin();
    const created = await uploadAs(adminA.token, 'sample.txt', fixture('sample.txt'), 'text/plain');
    const id = created.body.asset.id;

    const read = await request(app)
      .get(`/api/assets/${id}`)
      .set('Authorization', `Bearer ${adminB.token}`);
    const download = await request(app)
      .get(`/api/assets/${id}/file`)
      .set('Authorization', `Bearer ${adminB.token}`);
    const patch = await request(app)
      .patch(`/api/assets/${id}`)
      .set('Authorization', `Bearer ${adminB.token}`)
      .send({ title: 'Stolen' });
    const remove = await request(app)
      .delete(`/api/assets/${id}`)
      .set('Authorization', `Bearer ${adminB.token}`);

    for (const response of [read, download, patch, remove]) {
      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe('NOT_FOUND');
    }
  });
});

describe('POST /api/assets/:id/reprocess', () => {
  it('conflicts while the asset is not failed, and resets a failed asset', async () => {
    const admin = await setupAdmin();
    const created = await noteAs(admin.token);

    const conflict = await request(app)
      .post(`/api/assets/${created.body.asset.id}/reprocess`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(conflict.status).toBe(409);

    await Asset.updateOne(
      { _id: created.body.asset.id },
      { status: 'failed', errorMessage: 'boom', attempts: 2 },
    );

    const reset = await request(app)
      .post(`/api/assets/${created.body.asset.id}/reprocess`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(reset.status).toBe(202);
    expect(reset.body.asset).toMatchObject({ status: 'pending', errorMessage: null });

    const stored = await Asset.findById(created.body.asset.id);
    expect(stored.attempts).toBe(0);
  });
});
