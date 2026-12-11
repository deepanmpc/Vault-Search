// Register, login and /auth/me: the happy path plus the security rules.
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../src/app.js';
import { Organization } from '../../src/models/Organization.js';
import { User } from '../../src/models/User.js';
import { PASSWORD, registerOrg, uniqueEmail } from '../helpers/auth.js';
import { clearCollections, startTestDb, stopTestDb } from '../helpers/db.js';

beforeAll(startTestDb);
afterAll(stopTestDb);
afterEach(clearCollections);

describe('POST /api/auth/register', () => {
  it('creates an organization and its first admin, and returns a token', async () => {
    const email = uniqueEmail('founder');
    const response = await registerOrg({ orgName: 'Nova Labs', name: 'Nova Founder', email });

    expect(response.status).toBe(201);
    expect(typeof response.body.token).toBe('string');
    expect(response.body.user).toMatchObject({
      name: 'Nova Founder',
      email,
      role: 'admin',
    });
    expect(response.body.organization.name).toBe('Nova Labs');
    expect(response.text).not.toContain('passwordHash');

    const user = await User.findOne({ email }).select('+passwordHash');
    expect(user.passwordHash).not.toBe(PASSWORD);
  });

  it('stores the email in lowercase, so login is case-insensitive', async () => {
    const email = uniqueEmail('mixed').toUpperCase();
    const response = await registerOrg({ email });
    expect(response.status).toBe(201);
    expect(response.body.user.email).toBe(email.toLowerCase());

    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: email.toLowerCase(), password: PASSWORD });
    expect(login.status).toBe(200);
  });

  it('returns 409 for a duplicate email and leaves no orphan organization', async () => {
    const email = uniqueEmail('dupe');
    await registerOrg({ email });
    const second = await registerOrg({ email });

    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('CONFLICT');
    expect(await Organization.countDocuments()).toBe(1);
  });

  it('returns 400 with field details for a weak password', async () => {
    const response = await registerOrg({ password: 'short' });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(response.body.error.details.some((item) => item.path === 'password')).toBe(true);
  });
});

describe('POST /api/auth/login', () => {
  it('returns a token whose payload is only sub, orgId, role (+ iat/exp)', async () => {
    const email = uniqueEmail('login');
    const registered = await registerOrg({ email });

    const response = await request(app).post('/api/auth/login').send({ email, password: PASSWORD });

    expect(response.status).toBe(200);
    expect(response.body.user.email).toBe(email);
    expect(response.text).not.toContain('passwordHash');

    const payload = jwt.decode(response.body.token);
    expect(Object.keys(payload).sort()).toEqual(['exp', 'iat', 'orgId', 'role', 'sub']);
    expect(payload.sub).toBe(registered.body.user.id);
    expect(payload.orgId).toBe(registered.body.organization.id);
    expect(payload.role).toBe('admin');
  });

  it('gives the same 401 message for a wrong password and an unknown email', async () => {
    const email = uniqueEmail('same-error');
    await registerOrg({ email });

    const wrongPassword = await request(app)
      .post('/api/auth/login')
      .send({ email, password: 'WrongPass123' });
    const unknownEmail = await request(app)
      .post('/api/auth/login')
      .send({ email: uniqueEmail('ghost'), password: PASSWORD });

    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPassword.body.error.code).toBe('UNAUTHORIZED');
    expect(wrongPassword.body.error.message).toBe(unknownEmail.body.error.message);
  });
});

describe('GET /api/auth/me', () => {
  it('returns the user and organization for a valid token', async () => {
    const registered = await registerOrg();
    const response = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${registered.body.token}`);

    expect(response.status).toBe(200);
    expect(response.body.user.id).toBe(registered.body.user.id);
    expect(response.body.organization.name).toBe('Acme Corp');
    expect(response.text).not.toContain('passwordHash');
  });

  it('returns 401 without a token or with a bad token', async () => {
    const noToken = await request(app).get('/api/auth/me');
    const badToken = await request(app).get('/api/auth/me').set('Authorization', 'Bearer nope');

    expect(noToken.status).toBe(401);
    expect(noToken.body.error.code).toBe('UNAUTHORIZED');
    expect(badToken.status).toBe(401);
  });
});
