import http from 'node:http';

interface StageConfig {
  concurrency: number;
  totalRequests: number;
  name: string;
}

interface LatencyMetrics {
  min: number;
  p50: number;
  p95: number;
  p99: number;
  max: number;
  mean: number;
}

interface StageReport {
  stageName: string;
  concurrency: number;
  totalRequests: number;
  successful: number;
  rateLimited: number;
  errors: number;
  timeouts: number;
  durationSec: number;
  rps: number;
  latencies: LatencyMetrics;
  memoryMb: {
    heapUsed: number;
    heapTotal: number;
    rss: number;
  };
}

const STAGES: StageConfig[] = [
  { concurrency: 100, totalRequests: 100, name: 'Stage 1 (100 Virtual Users Concurrency)' },
  { concurrency: 250, totalRequests: 250, name: 'Stage 2 (250 Virtual Users Concurrency)' },
  { concurrency: 500, totalRequests: 500, name: 'Stage 3 (500 Virtual Users Concurrency)' },
  { concurrency: 1000, totalRequests: 1000, name: 'Stage 4 (1,000 Virtual Users Concurrency)' },
];

const TARGET_HOST = '127.0.0.1';
const TARGET_PORT = 3000;

const ENDPOINTS = [
  { path: '/api/referral/settings', method: 'GET' },
  { path: '/api/support-download-settings', method: 'GET' },
  {
    path: '/api/orders/calculate-payment',
    method: 'POST',
    body: JSON.stringify({
      orderTotalAmount: 1800,
      deliveryChargeAmount: 130,
      paymentType: 'partial_50',
    }),
  },
];

const agent = new http.Agent({
  keepAlive: true,
  maxSockets: 1000,
  timeout: 8000,
});

function calculatePercentiles(latencies: number[]): LatencyMetrics {
  if (latencies.length === 0) {
    return { min: 0, p50: 0, p95: 0, p99: 0, max: 0, mean: 0 };
  }
  const sorted = [...latencies].sort((a, b) => a - b);
  const min = sorted[0];
  const max = sorted[sorted.length - 1];
  const sum = sorted.reduce((acc, val) => acc + val, 0);
  const mean = Math.round(sum / sorted.length);

  const p50Index = Math.min(Math.floor(sorted.length * 0.5), sorted.length - 1);
  const p95Index = Math.min(Math.floor(sorted.length * 0.95), sorted.length - 1);
  const p99Index = Math.min(Math.floor(sorted.length * 0.99), sorted.length - 1);

  return {
    min,
    p50: sorted[p50Index],
    p95: sorted[p95Index],
    p99: sorted[p99Index],
    max,
    mean,
  };
}

function makeHttpRequest(
  reqIndex: number,
  timeoutMs = 6000
): Promise<{ statusCode: number; latencyMs: number; error?: string }> {
  const targetEndpoint = ENDPOINTS[reqIndex % ENDPOINTS.length];
  const start = Date.now();

  return new Promise((resolve) => {
    const req = http.request(
      {
        host: TARGET_HOST,
        port: TARGET_PORT,
        path: targetEndpoint.path,
        method: targetEndpoint.method,
        agent,
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': `AlFatiha-LoadTest-VU-${reqIndex}`,
          'X-Forwarded-For': `10.0.${Math.floor(reqIndex / 250)}.${(reqIndex % 250) + 1}`,
          ...(targetEndpoint.body ? { 'Content-Length': Buffer.byteLength(targetEndpoint.body) } : {}),
        },
      },
      (res) => {
        res.resume(); // Consume response stream
        res.on('end', () => {
          const latencyMs = Date.now() - start;
          resolve({ statusCode: res.statusCode || 0, latencyMs });
        });
      }
    );

    req.setTimeout(timeoutMs, () => {
      req.destroy();
      const latencyMs = Date.now() - start;
      resolve({ statusCode: 504, latencyMs, error: 'TIMEOUT' });
    });

    req.on('error', (err) => {
      const latencyMs = Date.now() - start;
      resolve({ statusCode: 500, latencyMs, error: err.message });
    });

    if (targetEndpoint.body) {
      req.write(targetEndpoint.body);
    }
    req.end();
  });
}

async function runStage(stage: StageConfig): Promise<StageReport> {
  console.log(`\n----------------------------------------------------------------------`);
  console.log(`▶ Executing ${stage.name}`);
  console.log(`  Target Concurrency: ${stage.concurrency} Virtual Users`);
  console.log(`  Total Requests Scheduled: ${stage.totalRequests}`);
  console.log(`----------------------------------------------------------------------`);

  const startTime = Date.now();
  const latencies: number[] = [];
  let successful = 0;
  let rateLimited = 0;
  let errors = 0;
  let timeouts = 0;

  // Execute in batches equal to stage concurrency
  const workers = Array.from({ length: stage.concurrency }).map(async (_, vuIndex) => {
    const res = await makeHttpRequest(vuIndex);
    latencies.push(res.latencyMs);

    if (res.statusCode >= 200 && res.statusCode < 300) {
      successful++;
    } else if (res.statusCode === 429) {
      rateLimited++;
    } else if (res.error === 'TIMEOUT') {
      timeouts++;
    } else {
      errors++;
    }
  });

  await Promise.all(workers);
  const durationSec = Math.max(0.001, (Date.now() - startTime) / 1000);
  const rps = Math.round(stage.totalRequests / durationSec);
  const metrics = calculatePercentiles(latencies);
  const mem = process.memoryUsage();

  const report: StageReport = {
    stageName: stage.name,
    concurrency: stage.concurrency,
    totalRequests: stage.totalRequests,
    successful,
    rateLimited,
    errors,
    timeouts,
    durationSec: Number(durationSec.toFixed(3)),
    rps,
    latencies: metrics,
    memoryMb: {
      heapUsed: Math.round(mem.heapUsed / 1024 / 1024),
      heapTotal: Math.round(mem.heapTotal / 1024 / 1024),
      rss: Math.round(mem.rss / 1024 / 1024),
    },
  };

  console.log(`  Duration: ${report.durationSec}s | Throughput: ${report.rps} req/sec`);
  console.log(`  Success (2xx): ${report.successful} | Rate-Limited (429): ${report.rateLimited} | Timeouts: ${report.timeouts} | Errors: ${report.errors}`);
  console.log(`  Latency — P50: ${report.latencies.p50}ms | P95: ${report.latencies.p95}ms | P99: ${report.latencies.p99}ms | Max: ${report.latencies.max}ms`);
  console.log(`  Memory — Heap: ${report.memoryMb.heapUsed}MB / ${report.memoryMb.heapTotal}MB | RSS: ${report.memoryMb.rss}MB`);

  return report;
}

async function runGradualLoadTestSuite() {
  console.log('======================================================================');
  console.log(' AL FATIHA — GRADUAL HTTP LOAD & CAPACITY BENCHMARK');
  console.log('======================================================================');
  console.log(`Target Host: http://${TARGET_HOST}:${TARGET_PORT}`);
  console.log(`Endpoints Tested: /api/referral/settings, /api/support-download-settings, /api/orders/calculate-payment`);

  const reports: StageReport[] = [];

  for (const stage of STAGES) {
    const report = await runStage(stage);
    reports.push(report);
    // 500ms breather between stages
    await new Promise((r) => setTimeout(r, 500));
  }

  agent.destroy();

  console.log('\n======================================================================');
  console.log(' LOAD TEST SUMMARY & CAPACITY BENCHMARK RESULTS');
  console.log('======================================================================');
  console.log('Stage                     | Concurrency | Requests | RPS    | P50 (ms) | P95 (ms) | P99 (ms) | Error %');
  console.log('--------------------------+-------------+----------+--------+----------+----------+----------+--------');

  for (const r of reports) {
    const errRate = (((r.errors + r.timeouts) / r.totalRequests) * 100).toFixed(1);
    const stagePadded = r.stageName.split('(')[0].trim().padEnd(25, ' ');
    const concPadded = String(r.concurrency).padEnd(11, ' ');
    const reqsPadded = String(r.totalRequests).padEnd(8, ' ');
    const rpsPadded = String(r.rps).padEnd(6, ' ');
    const p50Padded = String(r.latencies.p50).padEnd(8, ' ');
    const p95Padded = String(r.latencies.p95).padEnd(8, ' ');
    const p99Padded = String(r.latencies.p99).padEnd(8, ' ');
    console.log(`${stagePadded} | ${concPadded} | ${reqsPadded} | ${rpsPadded} | ${p50Padded} | ${p95Padded} | ${p99Padded} | ${errRate}%`);
  }
  console.log('======================================================================\n');
}

runGradualLoadTestSuite().catch((err) => {
  console.error('Load test suite error:', err);
  process.exit(1);
});
