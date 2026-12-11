// Team routes: admin-only access, member creation and the deletion guards.
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../src/app.js';
import { User } from '../../src/models/User.js';
import { PASSWORD, registerOrg, uniqueEmail } from '../helpers/auth.js';
import { clearCollections, startTestDb, stopTestDb } from '../helpers/db.js';

beforeAll(startTestDb);
afterAll(stopTestDb);
afterEach(clearCollections);

async function setupAdmin(orgName = 'Acme Corp') {
  const response = await registerOrg({ orgName });
  return { token: response.body.token, user: response.body.user };
}

async function addMember(adminToken, role = 'member') {
  const email = uniqueEmail(role);
  const response = await request(app)
    .post('/api/team')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ name: `${role} user`, email, password: PASSWORD, role });

  return { response, email };
}

describe('GET /api/team', () => {
  it('lists the org members for an admin', async () => {
    const admin = await setupAdmin();
    const { email } = await addMember(admin.token);

    const response = await request(app)
      .get('/api/team')
      .set('Authorization', `Bearer ${admin.token}`);

    expect(response.status).toBe(200);
    expect(response.body.items).toHaveLength(2);
    expect(response.body.items.map((user) => user.email)).toContain(email);
    expect(response.text).not.toContain('passwordHash');
  });

  it('returns 403 for a member', async () => {
    const admin = await setupAdmin();
    const { email } = await addMember(admin.token);

    const login = await request(app).post('/api/auth/login').send({ email, password: PASSWORD });
    const response = await request(app)
      .get('/api/team')
      .set('Authorization', `Bearer ${login.body.token}`);

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN');
  });
});

describe('POST /api/team', () => {
  it('creates a member who can log in and call /auth/me', async () => {
    const admin = await setupAdmin();
    const { response, email } = await addMember(admin.token);

    expect(response.status).toBe(201);
    expect(response.body.user.role).toBe('member');
    expect(response.text).not.toContain('passwordHash');

    const login = await request(app).post('/api/auth/login').send({ email, password: PASSWORD });
    expect(login.status).toBe(200);

    const me = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${login.body.token}`);
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe(email);
  });

  it('rejects a member trying to create another member', async () => {
    const admin = await setupAdmin();
    const { email } = await addMember(admin.token);
    const login = await request(app).post('/api/auth/login').send({ email, password: PASSWORD });

    const response = await request(app)
      .post('/api/team')
      .set('Authorization', `Bearer ${login.body.token}`)
      .send({ name: 'Sneaky', email: uniqueEmail('sneaky'), password: PASSWORD });

    expect(response.status).toBe(403);
  });
});

describe('DELETE /api/team/:userId', () => {
  it('deletes a member and invalidates their session', async () => {
    const admin = await setupAdmin();
    const { response: created, email } = await addMember(admin.token);
    const login = await request(app).post('/api/auth/login').send({ email, password: PASSWORD });

    const response = await request(app)
      .delete(`/api/team/${created.body.user.id}`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(response.status).toBe(204);

    // The JWT is still valid, but the user row is gone, so every route must fail.
    const me = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${login.body.token}`);
    const team = await request(app)
      .get('/api/team')
      .set('Authorization', `Bearer ${login.body.token}`);

    expect(me.status).toBe(401);
    expect(team.status).toBe(401);
  });

  it('uses the current database role instead of the stale role in the token', async () => {
    const admin = await setupAdmin();
    const { response: created, email } = await addMember(admin.token);
    const login = await request(app).post('/api/auth/login').send({ email, password: PASSWORD });

    const before = await request(app)
      .get('/api/team')
      .set('Authorization', `Bearer ${login.body.token}`);
    expect(before.status).toBe(403);

    // No role-update endpoint exists yet, so simulate a promotion directly in the DB.
    await User.findByIdAndUpdate(created.body.user.id, { role: 'admin' });

    const after = await request(app)
      .get('/api/team')
      .set('Authorization', `Bearer ${login.body.token}`);
    expect(after.status).toBe(200);
  });

  it('blocks deleting yourself (the last admin)', async () => {
    const admin = await setupAdmin();

    const response = await request(app)
      .delete(`/api/team/${admin.user.id}`)
      .set('Authorization', `Bearer ${admin.token}`);

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN');
  });

  it('returns 404 when an admin targets a user from another organization', async () => {
    const adminA = await setupAdmin('Org A');
    const adminB = await setupAdmin('Org B');

    const response = await request(app)
      .delete(`/api/team/${adminB.user.id}`)
      .set('Authorization', `Bearer ${adminA.token}`);

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('NOT_FOUND');
  });

  it('returns 400 for a malformed user id', async () => {
    const admin = await setupAdmin();

    const response = await request(app)
      .delete('/api/team/not-an-id')
      .set('Authorization', `Bearer ${admin.token}`);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });
});
