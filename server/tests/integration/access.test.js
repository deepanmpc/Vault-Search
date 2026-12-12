// Who may call what: every protected route needs a token, every admin route needs
// an admin. One table per rule, so a new route that forgets a guard fails here.
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../src/app.js';
import { env } from '../../src/config/env.js';
import { clearCollections, startTestDb, stopTestDb } from '../helpers/db.js';
import {
  authedRequest,
  createMember,
  createOrgAndLogin,
  login,
  PASSWORD,
} from '../helpers/auth.js';
import { embedTexts as fakeEmbedTexts } from '../helpers/fakeEmbedding.js';
import { searchDeps } from '../../src/services/searchService.js';

const MISSING_ID = '000000000000000000000000';

// Every route behind `authenticate`. Upload is included: the auth check runs before multer.
const PROTECTED_ROUTES = [
  ['get', '/api/auth/me'],
  ['get', '/api/team'],
  ['post', '/api/team'],
  ['delete', `/api/team/${MISSING_ID}`],
  ['post', '/api/assets/upload'],
  ['post', '/api/assets/note'],
  ['get', '/api/assets'],
  ['get', `/api/assets/${MISSING_ID}`],
  ['get', `/api/assets/${MISSING_ID}/file`],
  ['get', `/api/assets/${MISSING_ID}/thumbnail`],
  ['patch', `/api/assets/${MISSING_ID}`],
  ['delete', `/api/assets/${MISSING_ID}`],
  ['post', `/api/assets/${MISSING_ID}/reprocess`],
  ['get', '/api/search?q=anything'],
  ['get', `/api/search/similar/${MISSING_ID}`],
  ['get', '/api/stats'],
];

// Routes behind `requireRole('admin')`.
const ADMIN_ROUTES = [
  ['get', '/api/team'],
  ['post', '/api/team'],
  ['delete', `/api/team/${MISSING_ID}`],
];

const UNAUTHORIZED_CASES = [
  ['no header at all', null],
  ['an empty Bearer value', 'Bearer '],
  ['a non-Bearer scheme', 'Basic abc123'],
  ['a single word', 'Bearer not-a-token'],
  ['three fake segments', 'Bearer aaa.bbb.ccc'],
];

// The member search check must not load a real model in tests.
const originalSearchDeps = { ...searchDeps };
searchDeps.embedTexts = fakeEmbedTexts;
searchDeps.embedQueryForClip = async (text) => (await fakeEmbedTexts([text]))[0];

beforeAll(startTestDb);
afterAll(async () => {
  Object.assign(searchDeps, originalSearchDeps);
  await stopTestDb();
});
afterEach(clearCollections);

function signFor(user, options = {}) {
  return jwt.sign({ sub: user.id, orgId: user.orgId, role: user.role }, env.JWT_SECRET, {
    expiresIn: '8h',
    ...options,
  });
}

describe('authentication gate', () => {
  it.each(PROTECTED_ROUTES)('%s %s returns 401 without a token', async (method, url) => {
    const response = await request(app)[method](url);

    expect(response.status).toBe(401);
    expect(response.headers['content-type']).toMatch(/application\/json/);
    expect(response.body.error).toEqual({
      code: 'UNAUTHORIZED',
      message: expect.any(String),
    });
  });

  it.each(UNAUTHORIZED_CASES)('returns 401 for %s', async (_label, header) => {
    // A user exists so a valid header would succeed; these fail on the header alone.
    await createOrgAndLogin();
    const pending = request(app).get('/api/auth/me');
    if (header !== null) pending.set('Authorization', header);

    const response = await pending;

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
  });

  it('rejects an expired token', async () => {
    const admin = await createOrgAndLogin();
    const token = signFor(admin.user, { expiresIn: -60 });

    const response = await authedRequest(token, 'get', '/api/auth/me');

    expect(response.status).toBe(401);
    expect(response.body.error.message).toMatch(/expired/i);
  });

  it('rejects a token signed with another secret', async () => {
    const admin = await createOrgAndLogin();
    const token = jwt.sign(
      { sub: admin.user.id, orgId: admin.orgId, role: 'admin' },
      'a-different-secret-that-is-long-enough',
    );

    const response = await authedRequest(token, 'get', '/api/auth/me');

    expect(response.status).toBe(401);
  });

  it('rejects a tampered payload, even when the original was valid', async () => {
    const admin = await createOrgAndLogin();
    const [header, payload, signature] = signFor(admin.user).split('.');
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString());
    const forged = { ...decoded, role: 'admin', sub: MISSING_ID };
    const tampered = [
      header,
      Buffer.from(JSON.stringify(forged)).toString('base64url'),
      signature,
    ].join('.');

    const response = await authedRequest(tampered, 'get', '/api/team');

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
  });

  it('rejects a correctly signed token that has no subject', async () => {
    const admin = await createOrgAndLogin();
    const token = jwt.sign({ orgId: admin.orgId, role: 'admin' }, env.JWT_SECRET);

    const response = await authedRequest(token, 'get', '/api/auth/me');

    expect(response.status).toBe(401);
  });

  it('accepts a normal token, so the cases above fail for the right reason', async () => {
    const admin = await createOrgAndLogin();
    const response = await authedRequest(admin.token, 'get', '/api/auth/me');

    expect(response.status).toBe(200);
    expect(response.body.user.id).toBe(admin.user.id);
  });
});

describe('admin gate', () => {
  async function setupMember() {
    const admin = await createOrgAndLogin();
    const member = await createMember(admin.token);
    const session = await login(member.email, PASSWORD);
    return { admin, member, memberToken: session.body.token };
  }

  it.each(ADMIN_ROUTES)('%s %s returns 403 for a member', async (method, url) => {
    const { member, memberToken } = await setupMember();
    const target = url.endsWith(MISSING_ID) ? `/api/team/${member.response.body.user.id}` : url;

    const response = await authedRequest(memberToken, method, target);

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN');
  });

  it('still lets a member use the search and asset routes', async () => {
    const { memberToken } = await setupMember();

    const list = await authedRequest(memberToken, 'get', '/api/assets');
    const search = await authedRequest(memberToken, 'get', '/api/search?q=anything');
    const stats = await authedRequest(memberToken, 'get', '/api/stats');

    expect(list.status).toBe(200);
    expect(search.status).toBe(200);
    expect(stats.status).toBe(200);
  });
});
