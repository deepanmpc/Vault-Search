// Tenant isolation over the whole asset and search surface. One table lists every
// endpoint; org B must see nothing of org A's data, and org A must keep working.
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

// These tests are about tenancy, not the worker.
vi.mock('../../src/services/ingestionQueue.js', () => ({
  enqueueIngestion: () => false,
  requeueUnfinished: async () => 0,
  ingestionIdle: async () => {},
}));

import { app } from '../../src/app.js';
import { Asset } from '../../src/models/Asset.js';
import { Embedding } from '../../src/models/Embedding.js';
import { authedRequest, createOrgAndLogin } from '../helpers/auth.js';
import { embedTexts as fakeEmbedTexts } from '../helpers/fakeEmbedding.js';
import { searchDeps } from '../../src/services/searchService.js';
import { clearCollections, startTestDb, stopTestDb } from '../helpers/db.js';

// Search must not load a real model in tests: offline, slow and non-deterministic.
const originalSearchDeps = { ...searchDeps };
searchDeps.embedTexts = fakeEmbedTexts;
searchDeps.embedQueryForClip = async (text) => (await fakeEmbedTexts([text]))[0];

beforeAll(async () => {
  await startTestDb();
  // The search keyword leg needs the text index built before it can be read.
  await Embedding.init();
});
afterAll(async () => {
  Object.assign(searchDeps, originalSearchDeps);
  await stopTestDb();
});
afterEach(clearCollections);

async function seedOrgA() {
  const orgA = await createOrgAndLogin({ orgName: 'Org A' });
  const orgB = await createOrgAndLogin({ orgName: 'Org B' });

  const asset = await Asset.create({
    orgId: orgA.orgId,
    ownerId: orgA.user.id,
    type: 'document',
    title: 'Private report',
    tags: ['finance'],
    status: 'ready',
    chunkCount: 1,
    storagePath: `${orgA.orgId}/private.txt`,
    thumbnailPath: `${orgA.orgId}/thumbnails/private.webp`,
  });

  await Embedding.create({
    orgId: orgA.orgId,
    assetId: asset._id,
    modality: 'text',
    model: 'test-model',
    dim: 3,
    chunkIndex: 0,
    text: 'shared secret phrase',
    vector: [1, 0, 0],
  });

  return { orgA, orgB, asset };
}

describe('org B cannot touch org A assets', () => {
  const cases = [
    ['reads the asset', 'get', (id) => `/api/assets/${id}`, 404],
    ['downloads the file', 'get', (id) => `/api/assets/${id}/file`, 404],
    ['downloads the thumbnail', 'get', (id) => `/api/assets/${id}/thumbnail`, 404],
    ['patches metadata', 'patch', (id) => `/api/assets/${id}`, 404],
    ['deletes the asset', 'delete', (id) => `/api/assets/${id}`, 404],
    ['starts a reprocess', 'post', (id) => `/api/assets/${id}/reprocess`, 404],
    ['asks for similar assets', 'get', (id) => `/api/search/similar/${id}`, 404],
  ];

  it.each(cases)('returns %s -> %i', async (_label, method, path, status) => {
    const { orgB, asset } = await seedOrgA();

    // A valid body is required: validate() runs before the controller, so an
    // empty PATCH would fail with 400 before the org check could return 404.
    const pending = authedRequest(orgB.token, method, path(asset._id));
    const response = method === 'patch' ? await pending.send({ title: 'Hijacked' }) : await pending;

    expect(response.status).toBe(status);
    expect(response.body.error.code).toBe('NOT_FOUND');
  });

  it('keeps org A able to use the same endpoints', async () => {
    const { orgA, asset } = await seedOrgA();

    const detail = await authedRequest(orgA.token, 'get', `/api/assets/${asset._id}`);
    const similar = await authedRequest(orgA.token, 'get', `/api/search/similar/${asset._id}`);

    expect(detail.status).toBe(200);
    expect(detail.body.asset.title).toBe('Private report');
    // The seed has no neighbour, so an empty list is the correct org-scoped answer.
    expect(similar.status).toBe(200);
    expect(similar.body.results).toEqual([]);
  });
});

describe('org B lists and searches its own empty vault', () => {
  it('returns an empty library, stats and no search results', async () => {
    const { orgA, orgB } = await seedOrgA();

    const library = await authedRequest(orgB.token, 'get', '/api/assets');
    const stats = await authedRequest(orgB.token, 'get', '/api/stats');
    const search = await authedRequest(orgB.token, 'get', '/api/search?q=secret');
    const ownSearch = await authedRequest(orgA.token, 'get', '/api/search?q=secret');

    expect(library.status).toBe(200);
    expect(library.body).toMatchObject({ items: [], total: 0 });
    expect(stats.body).toEqual({
      byType: { document: 0, image: 0, note: 0 },
      byStatus: { pending: 0, processing: 0, ready: 0, failed: 0 },
      total: 0,
    });
    expect(search.body.total).toBe(0);
    expect(search.body.results).toEqual([]);
    expect(ownSearch.body.total).toBe(1);
  });

  it('cannot filter its way into another org by tag or type', async () => {
    const { orgB } = await seedOrgA();

    const tagged = await authedRequest(orgB.token, 'get', '/api/assets?tag=finance');
    const typed = await authedRequest(orgB.token, 'get', '/api/assets?type=document');

    expect(tagged.body.total).toBe(0);
    expect(typed.body.total).toBe(0);
  });
});

describe('the tenant id comes from the token, never the request', () => {
  it('ignores an orgId in the body and the query', async () => {
    const { orgA, orgB, asset } = await seedOrgA();

    const response = await request(app)
      .get(`/api/assets?orgId=${orgA.orgId}`)
      .set('Authorization', `Bearer ${orgB.token}`);
    const patch = await request(app)
      .patch(`/api/assets/${asset._id}?orgId=${orgA.orgId}`)
      .set('Authorization', `Bearer ${orgB.token}`)
      .send({ title: 'Hijacked', orgId: orgA.orgId });

    expect(response.body.total).toBe(0);
    expect(patch.status).toBe(404);
  });
});
