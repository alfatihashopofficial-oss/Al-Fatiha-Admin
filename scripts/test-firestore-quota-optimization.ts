import assert from 'node:assert/strict';
import {
  createSharedMulticastSubscription,
  getActiveSharedSubscriptionCount,
  isFirestoreQuotaError,
  isQuotaCircuitOpen,
  resetQuotaCircuitBreaker,
  tripQuotaCircuitBreaker,
} from '../src/services/firebaseClient';
import {
  DEFAULT_SUPPORT_DOWNLOAD_SETTINGS,
  fetchSupportDownloadSettings,
  getCachedSupportDownloadSettings,
  subscribeToSupportDownloadSettings,
} from '../src/services/supportDownloadService';
import {
  fetchAllProductsWithFallback,
  saveProductsToLocalCache,
} from '../src/services/adminService';

async function runTests() {
  console.log('Running Firestore Quota & Subscription Optimization Tests...\n');

  // Test 1: Multicast subscription deduplication & clean unsubscribe
  {
    resetQuotaCircuitBreaker();
    let underlyingListenerStartCount = 0;
    let underlyingListenerStopCount = 0;
    let emitFn: (data: { value: number }) => void = () => {};

    const receivedA: number[] = [];
    const receivedB: number[] = [];

    const unsubA = createSharedMulticastSubscription<{ value: number }>({
      key: 'test:shared:config',
      getInitialValue: () => ({ value: 10 }),
      onData: (d) => receivedA.push(d.value),
      startListener: (emit) => {
        underlyingListenerStartCount += 1;
        emitFn = emit;
        return () => {
          underlyingListenerStopCount += 1;
        };
      },
    });

    const unsubB = createSharedMulticastSubscription<{ value: number }>({
      key: 'test:shared:config',
      getInitialValue: () => ({ value: 10 }),
      onData: (d) => receivedB.push(d.value),
      startListener: (emit) => {
        underlyingListenerStartCount += 1;
        emitFn = emit;
        return () => {
          underlyingListenerStopCount += 1;
        };
      },
    });

    assert.equal(
      underlyingListenerStartCount,
      1,
      'Multiple subscribers to the same key must share a single underlying listener'
    );
    assert.equal(
      getActiveSharedSubscriptionCount('test:shared:config'),
      2,
      'Active subscriber count should be 2'
    );
    assert.deepEqual(receivedA, [10], 'Subscriber A should receive initial cached value immediately');
    assert.deepEqual(receivedB, [10], 'Subscriber B should receive initial cached value immediately');

    emitFn({ value: 42 });
    assert.deepEqual(receivedA, [10, 42], 'Subscriber A should receive live update');
    assert.deepEqual(receivedB, [10, 42], 'Subscriber B should receive live update');

    unsubA();
    assert.equal(
      underlyingListenerStopCount,
      0,
      'Underlying listener must remain active while Subscriber B is still mounted'
    );
    assert.equal(getActiveSharedSubscriptionCount('test:shared:config'), 1);

    unsubB();
    assert.equal(
      underlyingListenerStopCount,
      1,
      'Underlying listener must be torn down when the last subscriber unmounts'
    );
    assert.equal(getActiveSharedSubscriptionCount('test:shared:config'), 0);

    console.log('✅ Test 1 Passed: Shared multicast listener deduplicates & unsubscribes cleanly.');
  }

  // Test 2: Quota error detection trips the global quota circuit breaker
  {
    resetQuotaCircuitBreaker();
    assert.equal(isQuotaCircuitOpen(), false, 'Circuit breaker starts closed');

    const sampleQuotaError = new Error(
      'Quota limit exceeded. Cause - Quota exceeded for quota metric "Free daily read units per project (free tier database)"'
    );
    const detected = isFirestoreQuotaError(sampleQuotaError);
    assert.equal(detected, true, 'Should detect Firestore free daily read units quota error');
    assert.equal(
      isQuotaCircuitOpen(),
      true,
      'Detecting a quota error must automatically trip the quota circuit breaker'
    );

    console.log('✅ Test 2 Passed: Quota error detection trips the global circuit breaker.');
  }

  // Test 3: supportDownloadSettings serves cached configuration without network reads when circuit is open
  {
    tripQuotaCircuitBreaker();
    assert.equal(isQuotaCircuitOpen(), true);

    const cached = getCachedSupportDownloadSettings();
    assert.equal(
      cached.whatsappNumber,
      DEFAULT_SUPPORT_DOWNLOAD_SETTINGS.whatsappNumber,
      'Cached supportDownloadSettings should return valid default or cached phone'
    );

    const fetched = await fetchSupportDownloadSettings();
    assert.equal(
      fetched.whatsappNumber,
      cached.whatsappNumber,
      'fetchSupportDownloadSettings must return cached settings immediately when quota circuit is open'
    );

    let callbackCount = 0;
    const unsub1 = subscribeToSupportDownloadSettings((settings) => {
      callbackCount += 1;
      assert.ok(settings.whatsappNumber.length > 0);
    });
    const unsub2 = subscribeToSupportDownloadSettings((settings) => {
      callbackCount += 1;
      assert.ok(settings.aiBotDownloadTitle.length > 0);
    });

    assert.equal(
      callbackCount,
      2,
      'Both subscribers should receive cached supportDownloadSettings immediately without opening network listeners when circuit is open'
    );
    assert.equal(
      getActiveSharedSubscriptionCount('doc:supportDownloadSettings/global'),
      0,
      'No Firestore network listener should be opened while quota circuit is open'
    );

    unsub1();
    unsub2();
    console.log('✅ Test 3 Passed: supportDownloadSettings uses safe cache and avoids network reads on quota exhaustion.');
  }

  // Test 4: fetchAllProductsWithFallback does not trigger retry storms when quota circuit is open
  {
    // Seed genuine cached product to verify cache returns when quota circuit is open
    saveProductsToLocalCache([
      {
        id: 'test-cached-genuine-01',
        sku: 'SKU-CACHE-01',
        name: 'Cached Genuine Product',
        bengaliSubtitle: 'ক্যাশড আসল পণ্য',
        bengaliDescription: 'ক্যাশড বিবরণ',
        englishDescription: 'Cached Description',
        description: 'Cached Description',
        shortDescription: 'Cached Short Description',
        mainImage: 'https://images.unsplash.com/photo-1523275335684-37898b6baf30',
        additionalImages: [],
        category: "Men's Fashion",
        subcategory: 'panjabi',
        resellerBasePriceBdt: 1000,
        suggestedCustomerPriceBdt: 1500,
        priceBdt: 1000,
        suggestedResellerPriceBdt: 1500,
        availableSizes: ['M', 'L'],
        availableColors: ['White'],
        stockStatus: 'in_stock',
        stockQuantity: 20,
        publicationStatus: 'published',
        isSampleDemo: false,
        isPlaceholderDemo: false,
        specifications: ['100% Cotton'],
        deliveryEstimate: '2-3 Days',
        imageUrl: 'https://images.unsplash.com/photo-1523275335684-37898b6baf30',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ]);

    tripQuotaCircuitBreaker();
    const startMs = Date.now();
    const res = await fetchAllProductsWithFallback({ publishedOnly: true });
    const elapsedMs = Date.now() - startMs;

    assert.equal(
      res.source,
      'cache',
      `Expected cache fallback when quota circuit is open, got ${res.source}`
    );
    assert.ok(
      res.products.length > 0,
      'Fallback must return non-empty cached genuine products'
    );
    assert.ok(
      elapsedMs < 250,
      `Fallback should be instantaneous (<250ms) without retry loops, took ${elapsedMs}ms`
    );

    resetQuotaCircuitBreaker();
    console.log('✅ Test 4 Passed: Product fallback short-circuits immediately without retry loops when quota is exhausted.');
  }

  console.log('\n🎉 All 4/4 Firestore Quota & Subscription Optimization Tests Passed!');
}

runTests().catch((err) => {
  console.error('Test failed:', err);
  process.exit(1);
});
