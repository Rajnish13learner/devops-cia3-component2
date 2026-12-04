const request = require('supertest');
const { app } = require('./server');

describe('devops-cia3-app', () => {
  test('GET /healthz returns 200 and alive status', async () => {
    const res = await request(app).get('/healthz');
    expect(res.statusCode).toBe(200);
    expect(res.body.status).toBe('alive');
  });

  test('GET /readyz returns 200 and ready status', async () => {
    const res = await request(app).get('/readyz');
    expect(res.statusCode).toBe(200);
    expect(res.body.status).toBe('ready');
  });

  test('GET /api/info exposes service metadata', async () => {
    const res = await request(app).get('/api/info');
    expect(res.statusCode).toBe(200);
    expect(res.body.service).toBe('devops-cia3-app');
    expect(res.body).toHaveProperty('pod');
    expect(res.body).toHaveProperty('version');
  });

  test('GET /metrics exposes Prometheus metrics', async () => {
    await request(app).get('/healthz');
    const res = await request(app).get('/metrics');
    expect(res.statusCode).toBe(200);
    expect(res.text).toContain('http_requests_total');
    expect(res.text).toContain('http_request_duration_seconds');
    expect(res.text).toContain('process_cpu_user_seconds_total');
  });

  test('GET /api/work responds with ok or simulated error', async () => {
    const res = await request(app).get('/api/work?ms=5');
    expect([200, 500]).toContain(res.statusCode);
    expect(res.body).toHaveProperty('ok');
  });

  test('GET / serves the dashboard page', async () => {
    const res = await request(app).get('/');
    expect(res.statusCode).toBe(200);
    expect(res.text).toContain('DevOps CIA-3');
  });

  test('unknown route returns 404', async () => {
    const res = await request(app).get('/does-not-exist');
    expect(res.statusCode).toBe(404);
  });
});
