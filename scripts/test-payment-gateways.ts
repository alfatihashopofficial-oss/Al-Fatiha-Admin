import {
  DEFAULT_PAYMENT_GATEWAYS,
  mergeWithDefaultGateways,
} from '../src/services/orderSystemService';
import { PaymentGatewayConfig } from '../src/types/commerce';

function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ FAILED: ${message}`);
    process.exit(1);
  }
  console.log(`✅ PASSED: ${message}`);
}

console.log('--- Starting Payment Gateway Independent Persistence Tests ---');

// Test 1: Defaults include both bKash and Nagad
assert(
  DEFAULT_PAYMENT_GATEWAYS.some((g) => g.id === 'gateway-bkash' && g.type === 'bkash'),
  'DEFAULT_PAYMENT_GATEWAYS contains gateway-bkash'
);
assert(
  DEFAULT_PAYMENT_GATEWAYS.some((g) => g.id === 'gateway-nagad' && g.type === 'nagad'),
  'DEFAULT_PAYMENT_GATEWAYS contains gateway-nagad'
);

// Test 2: When Firestore only has bKash (e.g. admin saved bKash first)
const firestoreWithOnlyBkash: PaymentGatewayConfig[] = [
  {
    id: 'gateway-bkash',
    name: 'bKash (বিকাশ)',
    type: 'bkash',
    enabled: true,
    merchantNumber: '01711223344', // customized
    merchantType: 'personal',
    environment: 'live',
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T01:00:00.000Z',
  },
];

const mergedAfterBkashOnly = mergeWithDefaultGateways(firestoreWithOnlyBkash);
assert(
  mergedAfterBkashOnly.length >= 2,
  'Merged list has at least 2 gateways even when Firestore returns only bKash'
);

const bkashFound = mergedAfterBkashOnly.find((g) => g.id === 'gateway-bkash');
const nagadFound = mergedAfterBkashOnly.find((g) => g.id === 'gateway-nagad');

assert(
  bkashFound?.merchantNumber === '01711223344',
  'bKash retains updated custom merchant number (01711223344)'
);
assert(
  nagadFound !== undefined,
  'Nagad DOES NOT DISAPPEAR when Firestore only has bKash'
);
assert(
  nagadFound?.type === 'nagad' && nagadFound?.name === 'Nagad (নগদ)',
  'Nagad retains its original type, name, and identity'
);

// Test 3: When Firestore only has Nagad (e.g. admin saved Nagad first)
const firestoreWithOnlyNagad: PaymentGatewayConfig[] = [
  {
    id: 'gateway-nagad',
    name: 'Nagad (নগদ)',
    type: 'nagad',
    enabled: true,
    merchantNumber: '01899887766', // customized
    merchantType: 'personal',
    environment: 'live',
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T02:00:00.000Z',
  },
];

const mergedAfterNagadOnly = mergeWithDefaultGateways(firestoreWithOnlyNagad);
const bkashAfterNagad = mergedAfterNagadOnly.find((g) => g.id === 'gateway-bkash');
const nagadAfterNagad = mergedAfterNagadOnly.find((g) => g.id === 'gateway-nagad');

assert(
  bkashAfterNagad !== undefined,
  'bKash DOES NOT DISAPPEAR when Firestore only has Nagad'
);
assert(
  nagadAfterNagad?.merchantNumber === '01899887766',
  'Nagad retains updated custom merchant number (01899887766)'
);

// Test 4: When both exist with independent custom numbers
const firestoreWithBoth: PaymentGatewayConfig[] = [
  {
    id: 'gateway-bkash',
    name: 'bKash (বিকাশ)',
    type: 'bkash',
    enabled: true,
    merchantNumber: '01711223344',
    merchantType: 'personal',
    environment: 'live',
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T01:00:00.000Z',
  },
  {
    id: 'gateway-nagad',
    name: 'Nagad (নগদ)',
    type: 'nagad',
    enabled: true,
    merchantNumber: '01899887766',
    merchantType: 'merchant',
    environment: 'live',
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T02:00:00.000Z',
  },
];

const mergedBoth = mergeWithDefaultGateways(firestoreWithBoth);
const finalBkash = mergedBoth.find((g) => g.id === 'gateway-bkash');
const finalNagad = mergedBoth.find((g) => g.id === 'gateway-nagad');

assert(
  finalBkash?.merchantNumber === '01711223344',
  'bKash maintains its independent number (01711223344)'
);
assert(
  finalNagad?.merchantNumber === '01899887766',
  'Nagad maintains its independent number (01899887766)'
);
assert(
  finalBkash?.name === 'bKash (বিকাশ)' && finalNagad?.name === 'Nagad (নগদ)',
  'Both gateway names remain intact'
);
assert(
  finalBkash?.environment === 'live' && finalNagad?.environment === 'live',
  'Both gateway LIVE/TEST environments remain unchanged'
);
assert(
  finalBkash?.enabled === true && finalNagad?.enabled === true,
  'Both gateway Enabled/Disabled statuses remain unchanged'
);

console.log('--- ALL PAYMENT GATEWAY INDEPENDENCE TESTS PASSED SUCCESSFULLY! ---');
