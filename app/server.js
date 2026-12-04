/**
 * DevOps CIA-3 | Component-2
 * Sample web service instrumented for Prometheus.
 *
 * Endpoints:
 *   GET /           -> dashboard UI
 *   GET /api/info   -> app + pod metadata (proves which replica served you)
 *   GET /api/work   -> simulated workload (generates latency + error metrics)
 *   GET /healthz    -> liveness probe
 *   GET /readyz     -> readiness probe
 *   GET /metrics    -> Prometheus exposition format
 */
const express = require('express');
const os = require('os');
const client = require('prom-client');

const app = express();
const PORT = process.env.PORT || 3000;
const APP_VERSION = process.env.APP_VERSION || '1.0.0';

// ---------- Prometheus registry ----------
const register = new client.Registry();
register.setDefaultLabels({
  app: 'devops-cia3-app',
  version: APP_VERSION,
  pod: process.env.POD_NAME || os.hostname()
});
client.collectDefaultMetrics({ register });

const httpRequestsTotal = new client.Counter({
  name: 'http_requests_total',
  help: 'Total number of HTTP requests',
  labelNames: ['method', 'route', 'status_code'],
  registers: [register]
});

const httpRequestDuration = new client.Histogram({
  name: 'http_request_duration_seconds',
  help: 'HTTP request duration in seconds',
  labelNames: ['method', 'route', 'status_code'],
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
  registers: [register]
});

const inFlight = new client.Gauge({
  name: 'http_requests_in_flight',
  help: 'Number of HTTP requests currently being served',
  registers: [register]
});

const businessErrors = new client.Counter({
  name: 'app_simulated_errors_total',
  help: 'Simulated application errors (used for alerting demo)',
  registers: [register]
});

// ---------- middleware ----------
app.use((req, res, next) => {
  const end = httpRequestDuration.startTimer();
  inFlight.inc();
  res.on('finish', () => {
    const route = req.route ? req.route.path : req.path;
    const labels = { method: req.method, route, status_code: res.statusCode };
    end(labels);
    httpRequestsTotal.inc(labels);
    inFlight.dec();
  });
  next();
});

app.use(express.static(`${__dirname}/public`));

// ---------- routes ----------
app.get('/api/info', (req, res) => {
  res.json({
    service: 'devops-cia3-app',
    version: APP_VERSION,
    pod: process.env.POD_NAME || os.hostname(),
    node: process.env.NODE_NAME || 'local',
    namespace: process.env.POD_NAMESPACE || 'local',
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString()
  });
});

app.get('/api/work', async (req, res) => {
  const ms = Math.min(parseInt(req.query.ms || '0', 10) || Math.random() * 250, 3000);
  await new Promise((r) => setTimeout(r, ms));

  // 1 in 10 requests fails on purpose so the Grafana error panel is not flat
  if (Math.random() < 0.1) {
    businessErrors.inc();
    return res.status(500).json({ ok: false, error: 'simulated downstream failure', tookMs: Math.round(ms) });
  }
  return res.json({ ok: true, tookMs: Math.round(ms), pod: process.env.POD_NAME || os.hostname() });
});

app.get('/api/cpu', (req, res) => {
  // burns CPU briefly -> makes the HPA scale up during the load test
  const until = Date.now() + 200;
  let n = 0;
  while (Date.now() < until) n += Math.sqrt(n + 1);
  res.json({ ok: true, iterations: Math.round(n) });
});

app.get('/healthz', (req, res) => res.status(200).json({ status: 'alive' }));
app.get('/readyz', (req, res) => res.status(200).json({ status: 'ready' }));

app.get('/metrics', async (req, res) => {
  res.set('Content-Type', register.contentType);
  res.end(await register.metrics());
});

// ---------- bootstrap ----------
if (require.main === module) {
  const server = app.listen(PORT, () => {
    console.log(`devops-cia3-app v${APP_VERSION} listening on :${PORT}`);
  });

  // Graceful shutdown: Kubernetes sends SIGTERM during a rolling update.
  // Closing the server cleanly keeps the rollout zero-downtime and makes the
  // pod exit with code 0 instead of being reported as "Error".
  const shutdown = (signal) => {
    console.log(`${signal} received, draining connections...`);
    server.close(() => {
      console.log('server closed, exiting');
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 10000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

module.exports = { app, register };
