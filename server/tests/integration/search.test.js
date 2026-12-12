// Hybrid search end to end with controlled vectors: no model, no queue, exact ranking.
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { app } from '../../src/app.js';
import { RRF_K } from '../../src/config/searchConfig.js';
import { Asset } from '../../src/models/Asset.js';
import { Embedding } from '../../src/models/Embedding.js';
import { searchDeps } from '../../src/services/searchService.js';
import { registerOrg } from '../helpers/auth.js';
import { clearCollections, startTestDb, stopTestDb } from '../helpers/db.js';

const originalDeps = { ...searchDeps };
let textQuery = [1, 0, 0];
let clipQuery = [1, 0, 0];

async function setupAdmin() {
  const response = await registerOrg();
  return {
    token: response.body.token,
    userId: response.body.user.id,
    orgId: response.body.organization.id,
  };
}

async function createAsset(admin, fields = {}) {
  return Asset.create({
    orgId: admin.orgId,
    ownerId: admin.userId,
    type: 'document',
    title: 'Untitled asset',
    status: 'ready',
    tags: [],
    ...fields,
  });
}

async function addEmbedding(asset, { modality = 'text', text = null, vector, chunkIndex = 0 }) {
  return Embedding.create({
    orgId: asset.orgId,
    assetId: asset._id,
    modality,
    model: 'test-model',
    dim: vector.length,
    chunkIndex,
    ...(text ? { text } : {}),
    vector,
  });
}

function searchAs(token, query = '') {
  return request(app).get(`/api/search${query}`).set('Authorization', `Bearer ${token}`);
}

beforeAll(async () => {
  await startTestDb();
  // The keyword leg needs the text index; do not race the background build.
  await Embedding.init();
});

afterAll(stopTestDb);

beforeEach(() => {
  textQuery = [1, 0, 0];
  clipQuery = [1, 0, 0];
  searchDeps.embedTexts = async (texts) => texts.map(() => textQuery);
  searchDeps.embedQueryForClip = async () => clipQuery;
});

afterEach(async () => {
  Object.assign(searchDeps, originalDeps);
  await clearCollections();
});

describe('GET /api/search', () => {
  it('returns only the caller org assets', async () => {
    const adminA = await setupAdmin();
    const adminB = await setupAdmin();
    const asset = await createAsset(adminA, { title: 'Alpha report' });
    await addEmbedding(asset, { text: 'alpha report body', vector: [1, 0, 0] });

    const own = await searchAs(adminA.token, '?q=alpha');
    const foreign = await searchAs(adminB.token, '?q=alpha');

    expect(own.status).toBe(200);
    expect(own.body.total).toBe(1);
    expect(own.body.results[0].assetId).toBe(asset._id.toString());
    expect(foreign.body.total).toBe(0);
    expect(foreign.body.results).toEqual([]);
  });

  it('filters by type and skips the CLIP encoder when images are excluded', async () => {
    const admin = await setupAdmin();
    const document = await createAsset(admin, { title: 'Doc', type: 'document' });
    const note = await createAsset(admin, { title: 'Note', type: 'note' });
    const image = await createAsset(admin, { title: 'Image', type: 'image' });
    await addEmbedding(document, { text: 'doc body', vector: [1, 0, 0] });
    await addEmbedding(note, { text: 'note body', vector: [1, 0, 0] });
    await addEmbedding(image, { modality: 'image', vector: [1, 0, 0] });

    const clipSpy = vi.fn(async () => [1, 0, 0]);
    searchDeps.embedQueryForClip = clipSpy;

    const response = await searchAs(admin.token, '?q=body&type=note');

    expect(response.status).toBe(200);
    expect(response.body.results.map((item) => item.assetId)).toEqual([note._id.toString()]);
    expect(clipSpy).not.toHaveBeenCalled();
  });

  it('filters by tags', async () => {
    const admin = await setupAdmin();
    const finance = await createAsset(admin, { title: 'Finance', tags: ['finance'] });
    const hiring = await createAsset(admin, { title: 'Hiring', tags: ['hr'] });
    await addEmbedding(finance, { text: 'finance body', vector: [1, 0, 0] });
    await addEmbedding(hiring, { text: 'hiring body', vector: [1, 0, 0] });

    const response = await searchAs(admin.token, '?q=body&tags=finance');

    expect(response.body.results.map((item) => item.assetId)).toEqual([finance._id.toString()]);
  });

  it('still returns a keyword-only match when the vectors are below the threshold', async () => {
    const admin = await setupAdmin();
    const asset = await createAsset(admin, { title: 'Animal guide' });
    // Orthogonal to the query vector: cosine 0, so only $text can find it.
    await addEmbedding(asset, { text: 'zebra crossing rules', vector: [0, 1, 0] });

    const response = await searchAs(admin.token, '?q=zebra');

    expect(response.status).toBe(200);
    expect(response.body.total).toBe(1);
    expect(response.body.results[0]).toMatchObject({
      assetId: asset._id.toString(),
      matchedBy: ['keyword'],
    });
    expect(response.body.results[0].score).toBeCloseTo(1 / (RRF_K + 1), 12);
  });

  it('finds an image through its metadata text and adds a thumbnail URL', async () => {
    const admin = await setupAdmin();
    const image = await createAsset(admin, {
      title: 'red circle logo',
      type: 'image',
      thumbnailPath: 'thumbs/red.webp',
    });
    await addEmbedding(image, { text: 'red circle logo', vector: [1, 0, 0] });
    // The CLIP vector points elsewhere, so only the text side can match.
    await addEmbedding(image, { modality: 'image', vector: [0, 0, 1] });
    clipQuery = [0, 0, 1];

    const response = await searchAs(admin.token, '?q=red%20circle');

    expect(response.status).toBe(200);
    expect(response.body.results[0]).toMatchObject({
      assetId: image._id.toString(),
      type: 'image',
      thumbnailUrl: `/api/assets/${image._id}/thumbnail`,
    });
    expect(response.body.results[0].matchedBy).toContain('semantic-text');
  });

  it('never shows pending or failed assets, even if embeddings exist', async () => {
    const admin = await setupAdmin();
    const ready = await createAsset(admin, { title: 'Ready' });
    const pending = await createAsset(admin, { title: 'Pending', status: 'pending' });
    const failed = await createAsset(admin, { title: 'Failed', status: 'failed' });

    for (const asset of [ready, pending, failed]) {
      await addEmbedding(asset, { text: 'shared body', vector: [1, 0, 0] });
    }

    const response = await searchAs(admin.token, '?q=shared');

    expect(response.body.results.map((item) => item.assetId)).toEqual([ready._id.toString()]);
  });

  it('trims the snippet to 220 characters at a word boundary', async () => {
    const admin = await setupAdmin();
    const longText = 'searchable sentence about invoices and payments '.repeat(10);
    const asset = await createAsset(admin, { title: 'Long' });
    await addEmbedding(asset, { text: longText, vector: [1, 0, 0] });

    const response = await searchAs(admin.token, '?q=invoices');

    const { snippet } = response.body.results[0];
    expect(snippet.length).toBeLessThanOrEqual(220);
    expect(snippet.endsWith('…')).toBe(true);
    expect(snippet).not.toMatch(/ {2}/);
  });

  it('returns validation errors for bad input', async () => {
    const admin = await setupAdmin();
    const missing = await searchAs(admin.token);
    const long = await searchAs(admin.token, `?q=${'x'.repeat(301)}`);
    const limit = await searchAs(admin.token, '?q=ok&limit=51');
    const type = await searchAs(admin.token, '?q=ok&type=video');

    for (const response of [missing, long, limit, type]) {
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('requires a token', async () => {
    const response = await request(app).get('/api/search?q=anything');
    expect(response.status).toBe(401);
  });
});

describe('GET /api/search/similar/:assetId', () => {
  it('finds similar documents and excludes the seed', async () => {
    const admin = await setupAdmin();
    const seed = await createAsset(admin, { title: 'Seed' });
    const near = await createAsset(admin, { title: 'Near' });
    const far = await createAsset(admin, { title: 'Far' });
    await addEmbedding(seed, { text: 'seed body', vector: [1, 0, 0] });
    await addEmbedding(near, { text: 'near body', vector: [0.95, 0.05, 0] });
    await addEmbedding(far, { text: 'far body', vector: [0, 1, 0] });

    const response = await request(app)
      .get(`/api/search/similar/${seed._id}`)
      .set('Authorization', `Bearer ${admin.token}`);

    expect(response.status).toBe(200);
    expect(response.body.results.map((item) => item.assetId)).toEqual([near._id.toString()]);
    expect(response.body.results[0].matchedBy).toEqual(['semantic-text']);
  });

  it('finds similar images with the CLIP vectors only', async () => {
    const admin = await setupAdmin();
    const seed = await createAsset(admin, { title: 'Seed image', type: 'image' });
    const near = await createAsset(admin, { title: 'Near image', type: 'image' });
    const document = await createAsset(admin, { title: 'A document' });
    await addEmbedding(seed, { modality: 'image', vector: [1, 0, 0] });
    await addEmbedding(near, { modality: 'image', vector: [0.9, 0.1, 0] });
    await addEmbedding(document, { text: 'document body', vector: [1, 0, 0] });

    const response = await request(app)
      .get(`/api/search/similar/${seed._id}`)
      .set('Authorization', `Bearer ${admin.token}`);

    expect(response.body.results.map((item) => item.assetId)).toEqual([near._id.toString()]);
  });

  it('returns 404 for another org and 409 for an asset that is not ready', async () => {
    const admin = await setupAdmin();
    const other = await setupAdmin();
    const asset = await createAsset(admin, { title: 'Private' });
    await addEmbedding(asset, { text: 'private body', vector: [1, 0, 0] });
    const pending = await createAsset(admin, { title: 'Still working', status: 'pending' });

    const foreign = await request(app)
      .get(`/api/search/similar/${asset._id}`)
      .set('Authorization', `Bearer ${other.token}`);
    const notReady = await request(app)
      .get(`/api/search/similar/${pending._id}`)
      .set('Authorization', `Bearer ${admin.token}`);

    expect(foreign.status).toBe(404);
    expect(foreign.body.error.code).toBe('NOT_FOUND');
    expect(notReady.status).toBe(409);
    expect(notReady.body.error.code).toBe('CONFLICT');
  });
});

describe('GET /api/search boundaries', () => {
  it('accepts a 1-character and a 300-character query', async () => {
    const admin = await setupAdmin();

    const shortest = await searchAs(admin.token, '?q=a');
    const longest = await searchAs(admin.token, `?q=${'x'.repeat(300)}`);

    expect(shortest.status).toBe(200);
    expect(longest.status).toBe(200);
  });

  it('rejects an empty, blank or 301-character query', async () => {
    const admin = await setupAdmin();

    const empty = await searchAs(admin.token, '?q=');
    const blank = await searchAs(admin.token, '?q=%20%20');
    const tooLong = await searchAs(admin.token, `?q=${'x'.repeat(301)}`);

    for (const response of [empty, blank, tooLong]) {
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('rejects limit 0 and a non-numeric limit, and accepts the maximum', async () => {
    const admin = await setupAdmin();

    const zero = await searchAs(admin.token, '?q=x&limit=0');
    const notANumber = await searchAs(admin.token, '?q=x&limit=abc');
    const maximum = await searchAs(admin.token, '?q=x&limit=50');

    expect(zero.status).toBe(400);
    expect(notANumber.status).toBe(400);
    expect(maximum.status).toBe(200);
  });

  it('rejects more than ten tags', async () => {
    const admin = await setupAdmin();
    const tags = Array.from({ length: 11 }, (_, index) => `t${index}`).join(',');

    const response = await searchAs(admin.token, `?q=x&tags=${tags}`);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('applies the type and tag filters together', async () => {
    const admin = await setupAdmin();
    const financeDoc = await createAsset(admin, { title: 'Finance doc', tags: ['finance'] });
    const financeNote = await createAsset(admin, {
      title: 'Finance note',
      type: 'note',
      tags: ['finance'],
    });
    const hrDoc = await createAsset(admin, { title: 'Hiring doc', tags: ['hr'] });

    for (const asset of [financeDoc, financeNote, hrDoc]) {
      await addEmbedding(asset, { text: 'policy body', vector: [1, 0, 0] });
    }

    const response = await searchAs(admin.token, '?q=policy&tags=finance&type=document');

    expect(response.body.results.map((item) => item.assetId)).toEqual([
      financeDoc._id.toString(),
    ]);
  });
});

describe('GET /api/search/similar/:assetId edge cases', () => {
  it('rejects a malformed id and a limit of zero', async () => {
    const admin = await setupAdmin();
    const asset = await createAsset(admin, { title: 'Any' });
    await addEmbedding(asset, { text: 'body', vector: [1, 0, 0] });

    const badId = await request(app)
      .get('/api/search/similar/not-an-id')
      .set('Authorization', `Bearer ${admin.token}`);
    const badLimit = await request(app)
      .get(`/api/search/similar/${asset._id}?limit=0`)
      .set('Authorization', `Bearer ${admin.token}`);

    expect(badId.status).toBe(400);
    expect(badLimit.status).toBe(400);
    expect(badLimit.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('returns an empty list for a ready asset with no vectors', async () => {
    const admin = await setupAdmin();
    const empty = await createAsset(admin, { title: 'Ready but empty' });

    const response = await request(app)
      .get(`/api/search/similar/${empty._id}`)
      .set('Authorization', `Bearer ${admin.token}`);

    expect(response.status).toBe(200);
    expect(response.body.results).toEqual([]);
  });
});
