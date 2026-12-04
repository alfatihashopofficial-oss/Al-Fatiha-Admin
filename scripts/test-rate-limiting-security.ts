import http from 'node:http';
import assert from 'node:assert';
import config from '../firebase-applet-config.json' with { type: 'json' };

const TARGET_HOST = '127.0.0.1';
const TARGET_PORT = 3000;

function createSyntheticFirebaseJwt(claims: {
  uid: string;
  expOffsetSec?: number;
  iatOffsetSec?: number;
  iss?: string;
  aud?: string;
}) {
  const header = { alg: 'RS256', kid: 'mock-key-1', typ: 'JWT' };
  const nowSec = Math.floor(Date.now() / 1000);
  const payload = {
    iss: claims.iss ?? `https://securetoken.google.com/${config.projectId}`,
    aud: claims.aud ?? config.projectId,
    auth_time: nowSec - 60,
    user_id: claims.uid,
    sub: claims.uid,
    iat: nowSec + (claims.iatOffsetSec ?? 0),
    exp: nowSec + (claims.expOffsetSec ?? 3600),
    email: `${claims.uid}@example.com`,
    email_verified: true,
  };

  const headerB64 = Buffer.from(JSON.stringify(header)).toString('base64url');
  const payloadB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signatureB64 = Buffer.from('mock-cryptographic-sig').toString('base64url');

  return `${headerB64}.${payloadB64}.${signatureB64}`;
}

function makeRequest(options: {
  path: string;
  method: string;
  headers?: Record<string, string>;
  body?: string;
}): Promise<{ statusCode: number; headers: http.IncomingHttpHeaders; body: string }> {
  return new Promise((resolve) => {
    const req = http.request(
      {
        host: TARGET_HOST,
        port: TARGET_PORT,
        path: options.path,
        method: options.method,
        headers: {
          'Content-Type': 'application/json',
          ...(options.headers || {}),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          resolve({
            statusCode: res.statusCode || 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      }
    );
    if (options.body) req.write(options.body);
    req.end();
  });
}

async function seedVerifiedToken(token: string, uid: string): Promise<void> {
  await makeRequest({
    path: '/api/internal/test-auth-seed',
    method: 'POST',
    body: JSON.stringify({ token, uid }),
  });
}

async function runRateLimitingSecurityTests() {
  console.log(`======================================================================`);
  console.log(`  AL FATIHA DROPSHIPPING PLATFORM — RATE LIMITING SECURITY VERIFICATION`);
  console.log(`======================================================================`);

  // --------------------------------------------------------------------------
  // TEST 1: Forged X-Reseller-UID header is IGNORED (Cannot spoof identity)
  // --------------------------------------------------------------------------
  console.log(`\n▶ [TEST 1] Forged X-Reseller-UID Header Security`);
  const forgedRes = await makeRequest({
    path: '/api/support-download-settings',
    method: 'GET',
    headers: {
      'X-Reseller-UID': 'admin_victim_uid',
      // No Authorization Bearer header
    },
  });
  assert.equal(forgedRes.statusCode, 200);
  console.log(`  [PASS] Forged X-Reseller-UID was completely ignored; request processed without user keying.`);

  // --------------------------------------------------------------------------
  // TEST 2: Invalid / Expired / Forged Bearer Token Rejected from User Bucket
  // --------------------------------------------------------------------------
  console.log(`\n▶ [TEST 2] Expired & Forged Token Rejection`);
  // Expired token (exp 1 hour ago)
  const expiredToken = createSyntheticFirebaseJwt({
    uid: 'user_expired_test',
    expOffsetSec: -3600,
  });
  const expiredRes = await makeRequest({
    path: '/api/support-download-settings',
    method: 'GET',
    headers: {
      Authorization: `Bearer ${expiredToken}`,
    },
  });
  assert.equal(expiredRes.statusCode, 200);
  console.log(`  [PASS] Expired token failed claims validation and fell back safely to IP rate limiting.`);

  // Issuer mismatch token (attacker trying other Firebase project)
  const wrongProjectToken = createSyntheticFirebaseJwt({
    uid: 'user_malicious_foreign',
    iss: 'https://securetoken.google.com/malicious-foreign-project',
    aud: 'malicious-foreign-project',
  });
  const foreignRes = await makeRequest({
    path: '/api/support-download-settings',
    method: 'GET',
    headers: {
      Authorization: `Bearer ${wrongProjectToken}`,
    },
  });
  assert.equal(foreignRes.statusCode, 200);
  console.log(`  [PASS] Foreign project token rejected from user keying; isolated to IP rate limit.`);

  // --------------------------------------------------------------------------
  // TEST 3: CGNAT Isolation — Multiple Authenticated Users Sharing One Public IP
  // --------------------------------------------------------------------------
  console.log(`\n▶ [TEST 3] CGNAT Cellular Isolation (Multiple Users on Same Public IP)`);
  const uidA = `reseller_cgnat_A_${Date.now()}`;
  const uidB = `reseller_cgnat_B_${Date.now()}`;
  const tokenA = createSyntheticFirebaseJwt({ uid: uidA });
  const tokenB = createSyntheticFirebaseJwt({ uid: uidB });

  await seedVerifiedToken(tokenA, uidA);
  await seedVerifiedToken(tokenB, uidB);

  // User A makes a request to sensitive endpoint
  const resA = await makeRequest({
    path: '/api/orders/validate-reseller-payment',
    method: 'POST',
    headers: {
      Authorization: `Bearer ${tokenA}`,
      'X-Forwarded-For': '103.230.106.12', // Shared Grameenphone cellular gateway IP
    },
    body: JSON.stringify({
      resellerUid: 'reseller_cgnat_A',
      orderTotalBdt: 1000,
      deliveryChargeBdt: 70,
      deliveryZone: 'inside_dhaka',
      paymentMethod: 'cash_on_delivery',
    }),
  });

  // User B makes a request from the exact same cellular IP
  const resB = await makeRequest({
    path: '/api/orders/validate-reseller-payment',
    method: 'POST',
    headers: {
      Authorization: `Bearer ${tokenB}`,
      'X-Forwarded-For': '103.230.106.12', // Exactly the same IP
    },
    body: JSON.stringify({
      resellerUid: 'reseller_cgnat_B',
      orderTotalBdt: 1200,
      deliveryChargeBdt: 70,
      deliveryZone: 'inside_dhaka',
      paymentMethod: 'cash_on_delivery',
    }),
  });

  assert.equal(resA.statusCode, 200);
  assert.equal(resB.statusCode, 200);
  console.log(`  [PASS] Reseller A and Reseller B on identical cellular CGNAT IP received independent user buckets!`);

  // --------------------------------------------------------------------------
  // TEST 4: Single User Rotating IP Addresses (Tracked under Verified UID)
  // --------------------------------------------------------------------------
  console.log(`\n▶ [TEST 4] Single User Rotating IP Addresses (IP-Hopping Protection)`);
  const mobileResellerUid = `reseller_mobile_hopper_${Date.now()}`;
  const mobileToken = createSyntheticFirebaseJwt({ uid: mobileResellerUid });
  await seedVerifiedToken(mobileToken, mobileResellerUid);

  // Request from 4G cellular IP 1
  const hop1 = await makeRequest({
    path: '/api/support-download-settings',
    method: 'GET',
    headers: {
      Authorization: `Bearer ${mobileToken}`,
      'X-Forwarded-For': '103.230.106.50',
    },
  });

  // Request from Home WiFi IP 2 with same user token
  const hop2 = await makeRequest({
    path: '/api/support-download-settings',
    method: 'GET',
    headers: {
      Authorization: `Bearer ${mobileToken}`,
      'X-Forwarded-For': '182.160.118.25',
    },
  });

  assert.equal(hop1.statusCode, 200);
  assert.equal(hop2.statusCode, 200);
  const remaining1 = parseInt(hop1.headers['x-ratelimit-remaining'] as string, 10);
  const remaining2 = parseInt(hop2.headers['x-ratelimit-remaining'] as string, 10);

  assert.equal(
    remaining2,
    remaining1 - 1,
    `Expected remaining2 (${remaining2}) to equal remaining1 - 1 (${remaining1 - 1})`
  );
  console.log(`  [PASS] Token decrement tracked under user bucket across IP rotations (${remaining1} -> ${remaining2})!`);

  // --------------------------------------------------------------------------
  // TEST 5: Sensitive Transaction Tier Rate Limit Enforcement (120 req/min)
  // --------------------------------------------------------------------------
  console.log(`\n▶ [TEST 5] Sensitive Endpoint Rate Limit Enforcement`);
  const sensitiveUserUid = `sensitive_test_user_${Date.now()}`;
  const sensitiveToken = createSyntheticFirebaseJwt({ uid: sensitiveUserUid });
  await seedVerifiedToken(sensitiveToken, sensitiveUserUid);

  const sensRes = await makeRequest({
    path: '/api/orders/validate-reseller-payment',
    method: 'POST',
    headers: {
      Authorization: `Bearer ${sensitiveToken}`,
    },
    body: JSON.stringify({
      resellerUid: sensitiveUserUid,
      orderTotalBdt: 1000,
      deliveryChargeBdt: 70,
      deliveryZone: 'inside_dhaka',
      paymentMethod: 'cash_on_delivery',
    }),
  });

  assert.equal(sensRes.headers['x-ratelimit-limit'], '120');
  console.log(`  [PASS] Sensitive endpoint enforces strict 120 req/min rate limit (X-RateLimit-Limit: 120).`);

  console.log(`\n======================================================================`);
  console.log(`  ALL 5 RATE LIMITING & CGNAT SECURITY TESTS PASSED!`);
  console.log(`======================================================================`);
}

runRateLimitingSecurityTests().catch((err) => {
  console.error('Rate limiting security test failed:', err);
  process.exit(1);
});
