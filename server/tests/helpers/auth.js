// Test helpers for accounts: unique emails and a ready-to-use admin token.
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { expect } from 'vitest';
import { app } from '../../src/app.js';

export const PASSWORD = 'Password123';

export function uniqueEmail(prefix = 'user') {
  return `${prefix}-${randomUUID()}@example.com`;
}

// Admin creates a member and returns the credentials, ready to log in.
export async function createMember(adminToken, { name, role = 'member' } = {}) {
  const email = uniqueEmail(role);
  const response = await request(app)
    .post('/api/team')
    .set('Authorization', `Bearer ${adminToken}`)
    .send({ name: name ?? `${role} user`, email, password: PASSWORD, role });

  return { response, email, password: PASSWORD };
}

export async function login(email, password) {
  return request(app).post('/api/auth/login').send({ email, password });
}

export async function registerOrg(overrides = {}) {
  return request(app)
    .post('/api/auth/register')
    .send({
      orgName: 'Acme Corp',
      name: 'Admin User',
      email: uniqueEmail('admin'),
      password: PASSWORD,
      ...overrides,
    });
}

// The common setup in one call: a new org plus its admin token and ids.
export async function createOrgAndLogin(overrides = {}) {
  const response = await registerOrg(overrides);
  // Assert here, where status and body still exist, so a failed setup does not
  // surface ten lines later as "cannot read id of undefined".
  expect(response.status, JSON.stringify(response.body)).toBe(201);
  return {
    token: response.body.token,
    user: response.body.user,
    orgId: response.body.organization.id,
  };
}

// "As this user, do this" — keeps the auth header out of every assertion.
export function authedRequest(token, method, url) {
  return request(app)[method](url).set('Authorization', `Bearer ${token}`);
}
