// Every error response has the documented shape: { error: { code, message, details? } }.
// One table per status code, so a new error path cannot invent a new shape.
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/services/ingestionQueue.js', () => ({
  enqueueIngestion: () => false,
  requeueUnfinished: async () => 0,
  ingestionIdle: async () => {},
}));

import { app } from '../../src/app.js';
import { createMember, createOrgAndLogin, login, PASSWORD, uniqueEmail } from '../helpers/auth.js';
import { clearCollections, startTestDb, stopTestDb } from '../helpers/db.js';

const ALLOWED_ERROR_KEYS = ['code', 'message', 'details'];

beforeAll(startTestDb);
afterAll(stopTestDb);
afterEach(clearCollections);

function expectErrorShape(response, status, code) {
  expect(response.status).toBe(status);
  expect(response.headers['content-type']).toMatch(/application\/json/);
  expect(Object.keys(response.body)).toEqual(['error']);
  expect(response.body.error.code).toBe(code);
  expect(typeof response.body.error.message).toBe('string');
  expect(response.body.error.message.length).toBeGreaterThan(0);

  for (const key of Object.keys(response.body.error)) {
    expect(ALLOWED_ERROR_KEYS).toContain(key);
  }
  if (response.body.error.details) {
    expect(Array.isArray(response.body.error.details)).toBe(true);
    for (const detail of response.body.error.details) {
      expect(detail).toMatchObject({ path: expect.any(String), message: expect.any(String) });
    }
  }
}

describe('error responses by status', () => {
  it('400 for a malformed JSON body', async () => {
    const response = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"broken":');

    expectErrorShape(response, 400, 'VALIDATION_ERROR');
  });

  it('400 for a failed field validation, with details', async () => {
    const response = await request(app)
      .post('/api/auth/register')
      .send({ orgName: 'A', name: 'B', email: 'not-an-email', password: 'short' });

    expectErrorShape(response, 400, 'VALIDATION_ERROR');
    expect(response.body.error.details.length).toBeGreaterThan(0);
  });

  it('401 without a token', async () => {
    const response = await request(app).get('/api/assets');

    expectErrorShape(response, 401, 'UNAUTHORIZED');
  });

  it('403 when a member calls an admin route', async () => {
    const admin = await createOrgAndLogin();
    const member = await createMember(admin.token);
    const token = (await login(member.email, PASSWORD)).body.token;

    const response = await request(app).get('/api/team').set('Authorization', `Bearer ${token}`);

    expectErrorShape(response, 403, 'FORBIDDEN');
  });

  it('404 for an unknown route', async () => {
    const response = await request(app).get('/api/definitely-not-here');

    expectErrorShape(response, 404, 'NOT_FOUND');
  });

  it('404 for an unknown asset', async () => {
    const admin = await createOrgAndLogin();
    const response = await request(app)
      .get('/api/assets/000000000000000000000000')
      .set('Authorization', `Bearer ${admin.token}`);

    expectErrorShape(response, 404, 'NOT_FOUND');
  });

  it('409 for a duplicate email', async () => {
    const email = uniqueEmail('dupe');
    await request(app)
      .post('/api/auth/register')
      .send({ orgName: 'Acme', name: 'Admin', email, password: PASSWORD });

    const response = await request(app)
      .post('/api/auth/register')
      .send({ orgName: 'Other', name: 'Admin', email, password: PASSWORD });

    expectErrorShape(response, 409, 'CONFLICT');
  });

  it('400 for a malformed ObjectId in the path', async () => {
    const admin = await createOrgAndLogin();
    const response = await request(app)
      .get('/api/assets/not-an-id')
      .set('Authorization', `Bearer ${admin.token}`);

    expectErrorShape(response, 400, 'VALIDATION_ERROR');
  });

  it('415 for a rejected upload type', async () => {
    const admin = await createOrgAndLogin();
    const response = await request(app)
      .post('/api/assets/upload')
      .set('Authorization', `Bearer ${admin.token}`)
      .attach('file', Buffer.from('MZ'), {
        filename: 'tool.exe',
        contentType: 'application/x-msdownload',
      });

    expectErrorShape(response, 415, 'UNSUPPORTED_MEDIA_TYPE');
  });
});
