// /api/health with no database connection. The route is public, so it must answer
// even before Mongo is reachable; it reports the real state instead of failing.
// Implementation: 200 { status: 'ok', db: 'down', models: ... } — the status field
// describes the process, not the database. A 503 is not used, because the app is up
// and a load balancer should keep sending requests while Mongo reconnects.
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { app } from '../../src/app.js';

// No startTestDb here on purpose: mongoose is disconnected in this file.
describe('GET /api/health without a database', () => {
  it('answers 200 and reports db: down', async () => {
    const response = await request(app).get('/api/health');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      status: 'ok',
      db: 'down',
      models: { text: 'not_loaded', clip: 'not_loaded' },
    });
  });
});
