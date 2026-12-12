// The background pipeline end to end: text, images, retries, deletes, recovery.
// Embedding is replaced with a deterministic fake, so no model is downloaded.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { app } from '../../src/app.js';
import { env } from '../../src/config/env.js';
import { Asset } from '../../src/models/Asset.js';
import { Embedding } from '../../src/models/Embedding.js';
import {
  enqueueIngestion,
  ingestionDeps,
  ingestionIdle,
  requeueUnfinished,
} from '../../src/services/ingestionQueue.js';
import { AppError } from '../../src/utils/AppError.js';
import { registerOrg } from '../helpers/auth.js';
import { clearCollections, startTestDb, stopTestDb } from '../helpers/db.js';
import * as fakeEmbedding from '../helpers/fakeEmbedding.js';
import { waitFor, waitForStatus } from '../helpers/ingestion.js';

const UPLOAD_ROOT = path.resolve(env.UPLOAD_DIR);
const fixture = (name) => fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url));
const originalExtractText = ingestionDeps.extractText;

function uploadAs(token, filename, filePath, contentType) {
  return request(app)
    .post('/api/assets/upload')
    .set('Authorization', `Bearer ${token}`)
    .attach('file', filePath, { filename, contentType });
}

async function setupAdmin() {
  const response = await registerOrg();
  return {
    token: response.body.token,
    userId: response.body.user.id,
    orgId: response.body.organization.id,
  };
}

async function createAssetDirect(admin, fields) {
  return Asset.create({
    orgId: admin.orgId,
    ownerId: admin.userId,
    title: 'Direct asset',
    status: 'pending',
    ...fields,
  });
}

beforeAll(startTestDb);
afterAll(async () => {
  await ingestionIdle();
  await stopTestDb();
  await fsp.rm(UPLOAD_ROOT, { recursive: true, force: true });
});

beforeEach(() => {
  ingestionDeps.embedTexts = fakeEmbedding.embedTexts;
  ingestionDeps.embedImage = fakeEmbedding.embedImage;
});

afterEach(async () => {
  await ingestionIdle();
  ingestionDeps.extractText = originalExtractText;
  await clearCollections();
});

describe('ingestion of documents and notes', () => {
  it('turns a txt upload into ready chunks with 384-d embeddings', async () => {
    const admin = await setupAdmin();

    const upload = await uploadAs(admin.token, 'sample.txt', fixture('sample.txt'), 'text/plain');
    expect(upload.status).toBe(202);
    expect(upload.body.asset.status).toBe('pending');

    const asset = await waitForStatus(upload.body.asset.id, 'ready');
    expect(asset.chunkCount).toBeGreaterThan(0);
    expect(asset.errorMessage).toBeNull();

    const rows = await Embedding.find({ assetId: asset._id, modality: 'text' });
    expect(rows).toHaveLength(asset.chunkCount);
    for (const row of rows) {
      expect(row.dim).toBe(384);
      expect(row.vector).toHaveLength(384);
      expect(row.text.length).toBeGreaterThan(0);
    }
  });

  it('indexes a note from its title and body', async () => {
    const admin = await setupAdmin();
    const note = await request(app)
      .post('/api/assets/note')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ title: 'Planning note', content: 'Search should find this sentence.' });

    const asset = await waitForStatus(note.body.asset.id, 'ready');
    const rows = await Embedding.find({ assetId: asset._id });
    expect(rows).toHaveLength(asset.chunkCount);
    expect(rows[0].text).toContain('Planning note');
  });
});

describe('ingestion of images', () => {
  it('writes a thumbnail, one CLIP vector and one metadata vector', async () => {
    const admin = await setupAdmin();

    const upload = await uploadAs(admin.token, 'tiny.png', fixture('tiny.png'), 'image/png');
    const asset = await waitForStatus(upload.body.asset.id, 'ready');

    expect(asset.thumbnailPath).toBeTruthy();
    expect(fs.existsSync(path.join(UPLOAD_ROOT, asset.thumbnailPath))).toBe(true);

    const rows = await Embedding.find({ assetId: asset._id });
    expect(rows).toHaveLength(2);

    const image = rows.find((row) => row.modality === 'image');
    const text = rows.find((row) => row.modality === 'text');
    expect(image.dim).toBe(512);
    expect(image.vector).toHaveLength(512);
    expect(text.dim).toBe(384);
    expect(text.text).toContain('tiny');

    const thumbnail = await request(app)
      .get(`/api/assets/${asset._id}/thumbnail`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(thumbnail.status).toBe(200);
    expect(thumbnail.headers['content-type']).toContain('image/webp');
  });

  it('re-embeds only the metadata text after a PATCH', async () => {
    const admin = await setupAdmin();
    const upload = await uploadAs(admin.token, 'tiny.png', fixture('tiny.png'), 'image/png');
    const ready = await waitForStatus(upload.body.asset.id, 'ready');

    const beforeImage = await Embedding.findOne({ assetId: ready._id, modality: 'image' });
    const beforeText = await Embedding.findOne({ assetId: ready._id, modality: 'text' });

    const patch = await request(app)
      .patch(`/api/assets/${ready._id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ title: 'Renamed preview' });
    expect(patch.status).toBe(200);

    const updatedText = await waitFor(async () => {
      const row = await Embedding.findOne({ assetId: ready._id, modality: 'text' });
      return row?.text.includes('Renamed preview') ? row : null;
    });
    const afterImage = await Embedding.findOne({ assetId: ready._id, modality: 'image' });

    expect(updatedText._id.toString()).not.toBe(beforeText._id.toString());
    expect(afterImage._id.toString()).toBe(beforeImage._id.toString());
    expect(await Embedding.countDocuments({ assetId: ready._id })).toBe(2);
  });
});

describe('failures and retries', () => {
  it('retries three times, then marks the asset failed with a safe message', async () => {
    const admin = await setupAdmin();
    ingestionDeps.extractText = async () => {
      throw new AppError('UNPROCESSABLE', 422, 'No extractable text (scanned PDF?)');
    };

    const upload = await uploadAs(admin.token, 'sample.txt', fixture('sample.txt'), 'text/plain');
    const asset = await waitForStatus(upload.body.asset.id, 'failed', { timeoutMs: 10000 });

    expect(asset.attempts).toBe(3);
    expect(asset.errorMessage).toBe('No extractable text (scanned PDF?)');
    expect(await Embedding.countDocuments({ assetId: asset._id })).toBe(0);
  });

  it('fails a zero-byte text file with the extraction message', async () => {
    const admin = await setupAdmin();
    const emptyPath = path.join(os.tmpdir(), `vaultsearch-empty-${Date.now()}.txt`);
    await fsp.writeFile(emptyPath, '');

    try {
      const upload = await uploadAs(admin.token, 'empty.txt', emptyPath, 'text/plain');
      const asset = await waitForStatus(upload.body.asset.id, 'failed', { timeoutMs: 10000 });

      expect(asset.attempts).toBe(3);
      expect(asset.errorMessage).toBe('No extractable text');
      expect(await Embedding.countDocuments({ assetId: asset._id })).toBe(0);
    } finally {
      await fsp.rm(emptyPath, { force: true });
    }
  });

  it('never puts an internal error message in errorMessage', async () => {
    const admin = await setupAdmin();
    ingestionDeps.extractText = async () => {
      throw new Error('cannot read /var/db/password-file');
    };

    const upload = await uploadAs(admin.token, 'sample.txt', fixture('sample.txt'), 'text/plain');
    const asset = await waitForStatus(upload.body.asset.id, 'failed', { timeoutMs: 10000 });

    expect(asset.errorMessage).toBe('Ingestion failed');
    expect(asset.errorMessage).not.toContain('password');
  });

  it('reprocesses a failed asset back to ready', async () => {
    const admin = await setupAdmin();
    ingestionDeps.extractText = async () => {
      throw new AppError('UNPROCESSABLE', 422, 'No extractable text (scanned PDF?)');
    };

    const upload = await uploadAs(admin.token, 'sample.txt', fixture('sample.txt'), 'text/plain');
    await waitForStatus(upload.body.asset.id, 'failed', { timeoutMs: 10000 });

    ingestionDeps.extractText = originalExtractText;
    const reprocess = await request(app)
      .post(`/api/assets/${upload.body.asset.id}/reprocess`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(reprocess.status).toBe(202);
    expect(reprocess.body.asset.status).toBe('pending');

    const asset = await waitForStatus(upload.body.asset.id, 'ready');
    expect(asset.attempts).toBe(0);
    expect(asset.errorMessage).toBeNull();
    expect(await Embedding.countDocuments({ assetId: asset._id })).toBe(asset.chunkCount);
  });

  it('leaves no embeddings when the asset is deleted during processing', async () => {
    const admin = await setupAdmin();
    let release;
    let signalStarted;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    const started = new Promise((resolve) => {
      signalStarted = resolve;
    });
    ingestionDeps.embedTexts = async (texts) => {
      signalStarted();
      await gate;
      return fakeEmbedding.embedTexts(texts);
    };

    const upload = await uploadAs(admin.token, 'sample.txt', fixture('sample.txt'), 'text/plain');
    await started;

    const removed = await request(app)
      .delete(`/api/assets/${upload.body.asset.id}`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(removed.status).toBe(204);

    release();
    await ingestionIdle();

    expect(await Asset.findById(upload.body.asset.id)).toBeNull();
    expect(await Embedding.countDocuments({ assetId: upload.body.asset.id })).toBe(0);
  });
});

describe('queue recovery and de-duplication', () => {
  it('re-enqueues assets left pending by a crash', async () => {
    const admin = await setupAdmin();
    const asset = await createAssetDirect(admin, {
      type: 'note',
      title: 'Recovered note',
      noteContent: 'Text that was never indexed.',
    });

    const requeued = await requeueUnfinished();
    expect(requeued).toBe(1);

    const ready = await waitForStatus(asset._id, 'ready');
    expect(ready.chunkCount).toBeGreaterThan(0);
  });

  it('requeues an asset that was left processing', async () => {
    const admin = await setupAdmin();
    const asset = await createAssetDirect(admin, {
      type: 'note',
      title: 'Stuck note',
      noteContent: 'The worker died mid-job.',
      status: 'processing',
    });

    expect(await requeueUnfinished()).toBe(1);

    const ready = await waitForStatus(asset._id, 'ready');
    expect(ready.chunkCount).toBeGreaterThan(0);
  });

  it('does not queue the same asset twice', async () => {
    const admin = await setupAdmin();
    const asset = await createAssetDirect(admin, {
      type: 'note',
      title: 'Only once',
      noteContent: 'This must not be indexed twice.',
    });

    expect(enqueueIngestion(asset._id)).toBe(true);
    expect(enqueueIngestion(asset._id)).toBe(false);

    const ready = await waitForStatus(asset._id, 'ready');
    expect(await Embedding.countDocuments({ assetId: asset._id })).toBe(ready.chunkCount);
  });
});

describe('GET /api/stats', () => {
  it('counts the caller org by type and status only', async () => {
    const admin = await setupAdmin();
    const other = await setupAdmin();

    await createAssetDirect(admin, { type: 'document', status: 'ready' });
    await createAssetDirect(admin, { type: 'image', status: 'ready' });
    await createAssetDirect(admin, { type: 'note', status: 'failed', errorMessage: 'boom' });
    await createAssetDirect(other, { type: 'document', status: 'ready' });

    const response = await request(app)
      .get('/api/stats')
      .set('Authorization', `Bearer ${admin.token}`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      byType: { document: 1, image: 1, note: 1 },
      byStatus: { pending: 0, processing: 0, ready: 2, failed: 1 },
      total: 3,
    });
  });

  it('requires a token', async () => {
    const response = await request(app).get('/api/stats');
    expect(response.status).toBe(401);
  });
});
