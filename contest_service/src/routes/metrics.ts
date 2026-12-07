import type { NextFunction, Request, Response } from 'express'
import promClient from 'prom-client'

const register = promClient.register
promClient.collectDefaultMetrics({ register, prefix: 'contest_' })

const httpRequestsCounter = new promClient.Counter({
  name: 'contest_http_requests_total',
  help: 'Total number of HTTP requests handled by contest-service',
  labelNames: ['method', 'route', 'status_code'] as const,
  registers: [register],
});

const httpRequestDuration = new promClient.Histogram({
  name: 'contest_http_request_duration_seconds',
  help: 'HTTP request duration in seconds',
  labelNames: ['method', 'route', 'status_code'] as const,
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
  registers: [register],
})

const httpRequestsInFlight = new promClient.Gauge({
  name: 'contest_http_requests_in_flight',
  help: 'Number of HTTP requests currently being processed',
  registers: [register],
})

export const databaseReady = new promClient.Gauge({
  name: 'contest_database_ready',
  help: 'Whether contest-service can reach MongoDB (1 ready, 0 unavailable)',
  registers: [register],
})

function routeLabel(req: Request): string {
  if (req.route?.path) return `${req.baseUrl || ''}${req.route.path}`
  return req.path === '/metrics' ? '/metrics' : 'unmatched'
}

export const requestMetrics = (req: Request, res: Response, next: NextFunction) => {
  const started = process.hrtime.bigint()
  httpRequestsInFlight.inc()
  res.once('finish', () => {
    const labels = {
      method: req.method,
      route: routeLabel(req),
      status_code: res.statusCode.toString(),
    }
    httpRequestsCounter.inc(labels)
    httpRequestDuration.observe(labels, Number(process.hrtime.bigint() - started) / 1e9)
    httpRequestsInFlight.dec()
  })
  next()
}

export const requestCounterFunction = requestMetrics

// API GET /metrics handler
export const getMetrics = async (_req: Request, res: Response) => {
  res.set('Content-Type', register.contentType);
  res.end(await register.metrics());
}
