const express = require('express');
const path = require('path');
const os = require('os');
const client = require('prom-client');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const register = new client.Registry();
register.setDefaultLabels({ app: 'cloudops-web-app' });
client.collectDefaultMetrics({ register });

const httpRequestsTotal = new client.Counter({
  name: 'http_requests_total',
  help: 'Total number of HTTP requests',
  labelNames: ['method', 'route', 'status_code'],
  registers: [register]
});

const httpRequestDurationSeconds = new client.Histogram({
  name: 'http_request_duration_seconds',
  help: 'Duration of HTTP requests in seconds',
  labelNames: ['method', 'route', 'status_code'],
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
  registers: [register]
});

const activeTasksGauge = new client.Gauge({
  name: 'cloudops_active_tasks',
  help: 'Current number of active deployment tasks in memory',
  registers: [register]
});

app.use((req, res, next) => {
  if (req.path === '/metrics') return next();
  const end = httpRequestDurationSeconds.startTimer();
  res.on('finish', () => {
    const route = req.route ? req.route.path : req.path;
    const labels = {
      method: req.method,
      route,
      status_code: res.statusCode
    };
    httpRequestsTotal.inc(labels);
    end(labels);
  });
  next();
});

let tasks = [
  { id: 1, title: 'Verify OCI VCN & UFW Firewall Rules', status: 'Healthy', environment: 'Production', timestamp: new Date().toISOString() },
  { id: 2, title: 'Sync GHCR Image Digest via GitHub Actions', status: 'Healthy', environment: 'Production', timestamp: new Date().toISOString() }
];
activeTasksGauge.set(tasks.length);

app.get('/health', (req, res) => {
  res.status(200).json({
    status: 'UP',
    uptimeSeconds: Math.floor(process.uptime()),
    timestamp: new Date().toISOString()
  });
});

app.get('/api/status', (req, res) => {
  res.status(200).json({
    service: 'cloudops-web-app',
    version: process.env.APP_VERSION || '1.0.0',
    environment: process.env.NODE_ENV || 'production',
    hostname: os.hostname(),
    platform: `${os.type()} ${os.release()} (${os.arch()})`,
    uptimeSeconds: Math.floor(process.uptime()),
    memoryUsageMB: {
      rss: Math.round(process.memoryUsage().rss / 1024 / 1024),
      heapUsed: Math.round(process.memoryUsage().heapUsed / 1024 / 1024)
    },
    cpuLoadAvg: os.loadavg().map((n) => Number(n.toFixed(2))),
    timestamp: new Date().toISOString()
  });
});

app.get('/api/tasks', (req, res) => {
  res.status(200).json(tasks);
});

app.post('/api/tasks', (req, res) => {
  const { title, environment } = req.body;
  if (!title || typeof title !== 'string' || !title.trim()) {
    return res.status(400).json({ error: 'Task title is required' });
  }
  const newTask = {
    id: Date.now(),
    title: title.trim(),
    status: 'Healthy',
    environment: environment || 'Production',
    timestamp: new Date().toISOString()
  };
  tasks.unshift(newTask);
  activeTasksGauge.set(tasks.length);
  res.status(201).json(newTask);
});

app.delete('/api/tasks/:id', (req, res) => {
  const id = Number(req.params.id);
  const initialLength = tasks.length;
  tasks = tasks.filter((t) => t.id !== id);
  if (tasks.length === initialLength) {
    return res.status(404).json({ error: 'Task not found' });
  }
  activeTasksGauge.set(tasks.length);
  res.status(200).json({ deleted: id });
});

app.get('/api/simulate-load', async (req, res) => {
  const delayMs = Math.min(Number(req.query.ms) || 250, 3000);
  await new Promise((resolve) => setTimeout(resolve, delayMs));
  res.status(200).json({ simulatedDelayMs: delayMs, status: 'completed' });
});

app.get('/metrics', async (req, res) => {
  try {
    res.set('Content-Type', register.contentType);
    res.end(await register.metrics());
  } catch (err) {
    res.status(500).end(err.message);
  }
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`CloudOps server listening on port ${PORT}`);
});

process.on('SIGTERM', () => {
  server.close(() => process.exit(0));
});
