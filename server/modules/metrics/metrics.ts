import { timingSafeEqual } from 'node:crypto';
import type { Express } from 'express';

const BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5];

/** Used by the HTTP app and arena to expose process-level reliability measurements in Prometheus format. */
export function createMetrics(app: Express, token: string | undefined, secure: boolean) {
  let connections = 0;
  let requests = 0;
  let errors = 0;
  let commandErrors = 0;
  let acceptedMoves = 0;
  let moveSeconds = 0;
  const counts = BUCKETS.map(() => 0);
  const namespace = process.env.METRICS_EMF_NAMESPACE;
  const samples: number[] = [];
  let lastErrors = 0;

  function emit(values: Record<string, number | number[]>, units: Record<string, string>) {
    console.log(JSON.stringify({
      _aws: {
        Timestamp: Date.now(),
        CloudWatchMetrics: [{
          Namespace: namespace, Dimensions: [['Service']],
          Metrics: Object.keys(values).map((Name) => ({ Name, Unit: units[Name] })),
        }],
      },
      Service: 'Knightshift', ...values,
    }));
  }

  function flushSamples() {
    if (namespace && samples.length) emit({ MoveLatencyMs: samples.splice(0) }, { MoveLatencyMs: 'Milliseconds' });
  }

  function flush() {
    if (!namespace) return;
    flushSamples();
    emit({ ActiveConnections: connections, Errors: errors + commandErrors - lastErrors }, {
      ActiveConnections: 'Count', Errors: 'Count',
    });
    lastErrors = errors + commandErrors;
  }

  const interval = namespace ? setInterval(flush, 60_000) : undefined;
  interval?.unref();

  app.use((_request, response, next) => {
    response.once('finish', () => {
      requests++;
      if (response.statusCode >= 500) errors++;
    });
    next();
  });

  app.get('/api/metrics', (request, response) => {
    if (token) {
      const expected = Buffer.from(`Bearer ${token}`);
      const provided = Buffer.from(request.headers.authorization ?? '');
      if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
        return response.sendStatus(401);
      }
    } else if (secure || !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(request.socket.remoteAddress ?? '')) {
      return response.sendStatus(404);
    }

    response.set('Cache-Control', 'no-store').type('text/plain; version=0.0.4').send([
      '# TYPE knightshift_active_connections gauge',
      `knightshift_active_connections ${connections}`,
      '# TYPE knightshift_http_requests_total counter',
      `knightshift_http_requests_total ${requests}`,
      '# TYPE knightshift_http_errors_total counter',
      `knightshift_http_errors_total ${errors}`,
      '# TYPE knightshift_arena_errors_total counter',
      `knightshift_arena_errors_total ${commandErrors}`,
      '# TYPE knightshift_move_seconds histogram',
      ...BUCKETS.map((bucket, index) => `knightshift_move_seconds_bucket{le="${bucket}"} ${counts[index]}`),
      `knightshift_move_seconds_bucket{le="+Inf"} ${acceptedMoves}`,
      `knightshift_move_seconds_count ${acceptedMoves}`,
      `knightshift_move_seconds_sum ${moveSeconds}`,
      '',
    ].join('\n'));
  });

  return {
    stop() { clearInterval(interval); flush(); },
    socketChanged(delta: number) { connections += delta; },
    arenaError() { commandErrors++; },
    move(durationMs: number) {
      const seconds = durationMs / 1000;
      acceptedMoves++;
      moveSeconds += seconds;
      if (namespace) {
        samples.push(durationMs);
        if (samples.length === 100) flushSamples();
      }
      BUCKETS.forEach((bucket, index) => {
        if (seconds <= bucket) counts[index] = (counts[index] ?? 0) + 1;
      });
    },
  };
}
