import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  clearPrivateSharedSubscriptionChannels,
  createSharedMulticastSubscription,
  getActiveSharedSubscriptionCount,
  isFirestoreQuotaError,
  isQuotaCircuitOpen,
  resetQuotaCircuitBreaker,
  tripQuotaCircuitBreaker,
} from '../src/services/firebaseClient';
import {
  clearAllPrivateReadCaches,
  clearPrivateLocalStorageCaches,
  isKnownPrivateLocalStorageCacheKey,
  isPrivateSharedChannelKey,
  normalizeSafePageSize,
  RequestCoalescer,
  sliceCursorPageDocs,
  TtlReadCache,
} from '../src/utils/firestoreReadOptimizer';
import {
  adminProcessWithdrawalRequestAtomically,
  BOOTSTRAPPED_OWNER_ADMIN_EMAIL,
  fetchResellerWalletTransactionsPageForAdmin,
  invalidateAdminResellerWalletTransactionsCache,
  isVerifiedSuperAdminUser,
} from '../src/services/adminService';
import {
  fetchFranchisingOrdersPageForAdmin,
  invalidateFranchisingReadCaches,
  isVerifiedAdminEmailForFranchising,
  subscribeToSharedAdminFranchisingPrivateSecretsRaw,
} from '../src/services/franchisingService';
import {
  fetchFreelancingOrdersPageForAdmin,
  subscribeToAllFreelancingOrderInternalNotesForAdmin,
} from '../src/services/freelancingService';
import { fetchMyMobileRechargeOrdersPage } from '../src/services/mobileRechargeService';
import { fetchWebsiteOrdersPageForAdmin } from '../src/services/websiteManagementService';
import { fetchStgOrdersPageForAdmin } from '../src/services/stgService';
import { fetchSalesGuideLessonsPage } from '../src/services/salesGuideService';
import { fetchLearningVideosPage } from '../src/services/learningVideoService';
import {
  fetchReferralCommissionSettings,
  subscribeToReferralCommissionSettings,
} from '../src/services/referralService';

const ROOT = process.cwd();

function readSrc(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

async function runPhase2Tests() {
  console.log('====================================================================');
  console.log('Phase 2 — Global Firestore Read Optimization Verification Suite');
  console.log('Mode: Local Unit / Static / Mock Tests (Zero Live Firebase Writes/Reads)');
  console.log('====================================================================\n');

  let passedCount = 0;
  const totalCount = 18;

  const runTest = async (index: number, title: string, fn: () => Promise<void> | void) => {
    try {
      await fn();
      passedCount += 1;
      console.log(`✅ [PASS ${index}/${totalCount}] ${title}`);
    } catch (err) {
      console.error(`❌ [FAIL ${index}/${totalCount}] ${title}`);
      throw err;
    }
  };

  // --------------------------------------------------------------------------
  // 1. Duplicate Firestore Read Prevention
  // --------------------------------------------------------------------------
  await runTest(1, 'Duplicate Firestore Read Prevention', async () => {
    const franchisingSrc = readSrc('src/services/franchisingService.ts');
    const freelancingSrc = readSrc('src/services/freelancingService.ts');
    const referralSrc = readSrc('src/services/referralService.ts');
    const stgSrc = readSrc('src/services/stgService.ts');

    // No FRANCHISING_SYNC_EVENT -> getDocs() duplicate listeners
    assert.equal(
      /addEventListener\s*\(\s*FRANCHISING_SYNC_EVENT[\s\S]{0,400}getDocs\s*\(/.test(franchisingSrc),
      false,
      'franchisingService.ts must not trigger duplicate getDocs() on FRANCHISING_SYNC_EVENT'
    );
    assert.equal(
      /addEventListener\s*\(\s*FRANCHISING_SYNC_EVENT/.test(franchisingSrc),
      false,
      'franchisingService.ts must not attach window FRANCHISING_SYNC_EVENT listeners that re-read Firestore'
    );

    // No unconditional parallel vault / internal-notes / referral / stg HTTP fetch alongside onSnapshot
    assert.equal(
      /void\s+fetchFromServer\s*\(\s*\)/.test(freelancingSrc),
      false,
      'freelancingService.ts must not fire unconditional parallel fetchFromServer() alongside onSnapshot'
    );
    assert.equal(
      /fetchReferralCommissionSettings\s*\(\s*\)\s*\.then/.test(referralSrc),
      false,
      'referralService.ts must not fire unconditional parallel fetchReferralCommissionSettings() alongside onSnapshot'
    );
    assert.equal(
      /\/\/\s*Also pull server state on mount/.test(stgSrc),
      false,
      'stgService.ts must not fire unconditional parallel HTTP commission fetch on mount alongside onSnapshot'
    );

    // RequestCoalescer deduplicates 10 concurrent identical calls into 1 execution
    const coalescer = new RequestCoalescer();
    let executionCount = 0;
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        coalescer.coalesce('dup-read-key', async () => {
          executionCount += 1;
          await new Promise((resolve) => setTimeout(resolve, 15));
          return 'coalesced-ok';
        })
      )
    );
    assert.equal(executionCount, 1, 'RequestCoalescer must execute 10 concurrent calls only once');
    assert.equal(results.every((r: string) => r === 'coalesced-ok'), true);
    assert.equal(coalescer.inFlightCount(), 0, 'In-flight map must clear after completion');
  });

  // --------------------------------------------------------------------------
  // 2. Shared Subscription Multicast
  // --------------------------------------------------------------------------
  await runTest(2, 'Shared Subscription Multicast', () => {
    resetQuotaCircuitBreaker();
    const freelancingSrc = readSrc('src/services/freelancingService.ts');
    const franchisingSrc = readSrc('src/services/franchisingService.ts');

    // Verify Freelancing reuses Franchising's shared multicast raw streams
    const requiredSharedStreams = [
      'subscribeToSharedEnabledFranchisingCategoriesRaw',
      'subscribeToSharedPublishedFranchisingItemsRaw',
      'subscribeToSharedUserFranchisingOrdersRaw',
      'subscribeToSharedAdminFranchisingCategoriesRaw',
      'subscribeToSharedAdminFranchisingItemsRaw',
      'subscribeToSharedAdminFranchisingOrdersRaw',
      'subscribeToSharedAdminFranchisingPrivateSecretsRaw',
    ];
    for (const fnName of requiredSharedStreams) {
      assert.equal(
        franchisingSrc.includes(`export function ${fnName}`),
        true,
        `franchisingService.ts must export ${fnName}`
      );
      assert.equal(
        freelancingSrc.includes(fnName),
        true,
        `freelancingService.ts must reuse ${fnName}`
      );
    }

    // Runtime unit proof: 3 subscribers to the same shared key open exactly 1 underlying listener
    let starts = 0;
    let stops = 0;
    let pushUpdate: (val: string[]) => void = () => {};
    const seen: string[][] = [[], [], []];

    const unsubs = [0, 1, 2].map((idx) =>
      createSharedMulticastSubscription<string[]>({
        key: 'shared:franchisingItems:published:unit-test',
        getInitialValue: () => ['cached-1'],
        onData: (items) => seen[idx].push(items.join(',')),
        startListener: (emit) => {
          starts += 1;
          pushUpdate = emit;
          return () => {
            stops += 1;
          };
        },
      })
    );

    assert.equal(starts, 1, '3 subscribers on identical shared key must open only 1 listener');
    assert.equal(getActiveSharedSubscriptionCount('shared:franchisingItems:published:unit-test'), 3);

    pushUpdate(['live-1', 'live-2']);
    for (const idx of [0, 1, 2]) {
      assert.deepEqual(seen[idx], ['cached-1', 'live-1,live-2']);
    }

    unsubs.forEach((u) => u());
    assert.equal(stops, 1, 'Underlying listener must stop once all 3 subscribers unmount');
    assert.equal(getActiveSharedSubscriptionCount('shared:franchisingItems:published:unit-test'), 0);
  });

  // --------------------------------------------------------------------------
  // 3. Tab-based Lazy Loading (Admin Panel)
  // --------------------------------------------------------------------------
  await runTest(3, 'Tab-based Lazy Loading (Admin Panel)', () => {
    const adminViewSrc = readSrc('src/components/views/AdminPanelView.tsx');

    // Global walletTransactions listener must be completely removed from AdminPanelView
    assert.equal(
      adminViewSrc.includes('subscribeToAllTransactionsForAdmin'),
      false,
      'AdminPanelView.tsx must NOT use global subscribeToAllTransactionsForAdmin listener'
    );

    // Verify lazy tab-gated hooks exist for all 11 secondary collections
    const tabGuards = [
      {
        label: 'walletDeposits',
        pattern: /activeTab\s*!==\s*'withdrawals'\s*&&\s*activeTab\s*!==\s*'deposit_management'/,
      },
      { label: 'banners', pattern: /activeTab\s*!==\s*'homepage_banners'/ },
      { label: 'notices', pattern: /activeTab\s*!==\s*'notices'/ },
      { label: 'reviews', pattern: /activeTab\s*!==\s*'reviews'/ },
      { label: 'internalNotesMap', pattern: /activeTab\s*!==\s*'support_tickets'/ },
      { label: 'siteContent', pattern: /activeTab\s*!==\s*'policies_company'/ },
      { label: 'auditLogs', pattern: /activeTab\s*!==\s*'audit_logs'/ },
      { label: 'aiAgent', pattern: /activeTab\s*!==\s*'ai_agent_subscriptions'/ },
    ];
    for (const guard of tabGuards) {
      assert.equal(
        guard.pattern.test(adminViewSrc),
        true,
        `AdminPanelView.tsx must lazily gate ${guard.label} by activeTab`
      );
    }

    // Confirm all 4 AI Agent listeners are inside the ai_agent_subscriptions lazy effect
    const aiBlockIdx = adminViewSrc.indexOf("activeTab !== 'ai_agent_subscriptions'");
    assert.ok(aiBlockIdx > 0, 'ai_agent_subscriptions lazy tab guard must exist');
    const aiBlockSlice = adminViewSrc.slice(aiBlockIdx, aiBlockIdx + 1600);
    assert.ok(aiBlockSlice.includes('subscribeToAiAgentPlans'));
    assert.ok(aiBlockSlice.includes('subscribeToAiAgentPaymentConfig'));
    assert.ok(aiBlockSlice.includes('subscribeToAllAiAgentPaymentsForAdmin'));
    assert.ok(aiBlockSlice.includes('subscribeToAllAiAgentSubscriptionsForAdmin'));
  });

  // --------------------------------------------------------------------------
  // 4. Route-based Lazy Loading (App.tsx)
  // --------------------------------------------------------------------------
  await runTest(4, 'Route-based Lazy Loading (App.tsx)', () => {
    const appSrc = readSrc('src/App.tsx');

    // Verify route predicates exist and exclude homepage '/'
    assert.ok(
      appSrc.includes('needsFreelancingCatalogRoute'),
      'App.tsx must define needsFreelancingCatalogRoute'
    );
    assert.ok(
      appSrc.includes('needsFranchisingCatalogRoute'),
      'App.tsx must define needsFranchisingCatalogRoute'
    );
    assert.ok(
      appSrc.includes('needsFreelancingOrdersRoute'),
      'App.tsx must define needsFreelancingOrdersRoute'
    );

    // Check that freelancing/franchising subscriptions are gated by route predicates
    assert.equal(
      /if\s*\(\s*!needsFreelancingCatalogRoute\s*\)\s*\{[\s\S]{0,120}return;\s*\}\s*const\s+unsubFreelancing\s*=\s*subscribeToPublishedFreelancingItems/.test(
        appSrc
      ),
      true,
      'subscribeToPublishedFreelancingItems must be lazily gated by needsFreelancingCatalogRoute'
    );
    assert.equal(
      /if\s*\(\s*!needsFranchisingCatalogRoute\s*\)\s*\{[\s\S]{0,120}return;\s*\}\s*const\s+unsubFranchising\s*=\s*subscribeToPublishedFranchisingItems/.test(
        appSrc
      ),
      true,
      'subscribeToPublishedFranchisingItems must be lazily gated by needsFranchisingCatalogRoute'
    );
    assert.equal(
      /if\s*\(\s*!needsFreelancingOrdersRoute[\s\S]{0,220}authSession\.uid[\s\S]{0,160}return;\s*\}[\s\S]{0,80}const\s+unsubFreelancingOrders\s*=\s*subscribeToMyFreelancingOrders/.test(
        appSrc
      ),
      true,
      'subscribeToMyFreelancingOrders must be lazily gated by needsFreelancingOrdersRoute + authSession.uid'
    );

    // Ensure homepage '/' is NOT included in any of the lazy route checks
    const routeCheckBlock = appSrc.slice(
      appSrc.indexOf('needsFreelancingCatalogRoute'),
      appSrc.indexOf('needsFreelancingCatalogRoute') + 650
    );
    assert.equal(
      routeCheckBlock.includes("knownRoute === '/'"),
      false,
      'Homepage route "/" must never trigger Freelancing/Franchising lazy listeners'
    );
  });

  // --------------------------------------------------------------------------
  // 5. Listener Unsubscribe Cleanup
  // --------------------------------------------------------------------------
  await runTest(5, 'Listener Unsubscribe Cleanup', () => {
    resetQuotaCircuitBreaker();
    let privateStops = 0;
    let publicStops = 0;

    const unsubPrivate = createSharedMulticastSubscription<string>({
      key: 'orders:user:uid-alpha',
      onData: () => {},
      startListener: () => () => {
        privateStops += 1;
      },
    });
    const unsubPublic = createSharedMulticastSubscription<string>({
      key: 'websitePackages:published:unit-test',
      onData: () => {},
      startListener: () => () => {
        publicStops += 1;
      },
    });

    assert.equal(getActiveSharedSubscriptionCount('orders:user:uid-alpha'), 1);
    assert.equal(getActiveSharedSubscriptionCount('websitePackages:published:unit-test'), 1);

    // Simulating logout / account switch must tear down private channels while preserving public ones
    clearPrivateSharedSubscriptionChannels();
    assert.equal(privateStops, 1, 'Private channel must be unsubscribed on logout/account switch');
    assert.equal(getActiveSharedSubscriptionCount('orders:user:uid-alpha'), 0);
    assert.equal(publicStops, 0, 'Public catalog channel should remain active during cleanup');

    // Explicit unmount cleans up public channel too
    unsubPrivate();
    unsubPublic();
    assert.equal(publicStops, 1, 'Public channel must unsubscribe cleanly on unmount');
    assert.equal(getActiveSharedSubscriptionCount('websitePackages:published:unit-test'), 0);
  });

  // --------------------------------------------------------------------------
  // 6. Support Ticket Re-subscribe Bug Fix
  // --------------------------------------------------------------------------
  await runTest(6, 'Support Ticket Re-subscribe Bug Fix', () => {
    const adminViewSrc = readSrc('src/components/views/AdminPanelView.tsx');
    const idx = adminViewSrc.indexOf('subscribeToSupportTicketMessages(');
    assert.ok(idx > 0, 'subscribeToSupportTicketMessages call must exist in AdminPanelView.tsx');

    // Inspect the useEffect block enclosing subscribeToSupportTicketMessages
    const effectStart = adminViewSrc.lastIndexOf('useEffect(', idx);
    const effectEnd = adminViewSrc.indexOf(']);', idx);
    assert.ok(effectStart > 0 && effectEnd > idx, 'Must locate Support Ticket Messages useEffect');

    const effectBlock = adminViewSrc.slice(effectStart, effectEnd + 3);
    const depMatch = effectBlock.match(/,\s*\[([^\]]*)\]\s*\)\s*;/);
    assert.ok(depMatch, 'Support Ticket Messages useEffect must have explicit dependency array');
    const deps = depMatch[1];

    assert.equal(
      deps.includes('selectedTicketId'),
      true,
      'Support Ticket Messages effect must depend on selectedTicketId'
    );
    assert.equal(
      /\bsupportTickets\b/.test(deps),
      false,
      'Support Ticket Messages effect must NOT depend on supportTickets array (prevents re-subscribe storms)'
    );
    assert.equal(
      /\bselectedTicketModal\b/.test(deps),
      false,
      'Support Ticket Messages effect must NOT depend on full selectedTicketModal object'
    );
  });

  // --------------------------------------------------------------------------
  // 7. Wallet Transactions Per-UID Isolation
  // --------------------------------------------------------------------------
  await runTest(7, 'Wallet Transactions Per-UID Isolation', async () => {
    const adminServiceSrc = readSrc('src/services/adminService.ts');
    const adminViewSrc = readSrc('src/components/views/AdminPanelView.tsx');

    // Static verification of per-UID query, limit, and strict client-side isolation filter
    assert.ok(
      adminServiceSrc.includes('export async function fetchResellerWalletTransactionsPageForAdmin'),
      'adminService.ts must export fetchResellerWalletTransactionsPageForAdmin'
    );
    const fnStart = adminServiceSrc.indexOf('export async function fetchResellerWalletTransactionsPageForAdmin');
    const fnBody = adminServiceSrc.slice(fnStart, fnStart + 2600);
    assert.ok(
      fnBody.includes("where('resellerUid', '==', cleanUid)"),
      'Wallet transactions pagination must query strictly where resellerUid == cleanUid'
    );
    assert.ok(
      fnBody.includes('limit(safePageSize + 1)'),
      'Wallet transactions pagination must apply safe limit(safePageSize + 1)'
    );
    assert.ok(
      fnBody.includes('recordUid !== cleanUid'),
      'Wallet transactions mapper must enforce strict per-UID record isolation'
    );
    assert.ok(
      adminViewSrc.includes('fetchResellerWalletTransactionsPageForAdmin') &&
        adminViewSrc.includes('modalResellerTxns') &&
        adminViewSrc.includes('handleLoadMoreModalResellerTxns'),
      'Withdrawal Modal in AdminPanelView.tsx must use per-UID paginated transactions with Load More'
    );

    // Runtime unit check: empty UID returns empty without querying Firestore
    const emptyRes = await fetchResellerWalletTransactionsPageForAdmin({ resellerUid: '' });
    assert.deepEqual(emptyRes.items, []);
    assert.equal(emptyRes.nextCursor, null);
    assert.equal(emptyRes.hasMore, false);
    invalidateAdminResellerWalletTransactionsCache();
  });

  // --------------------------------------------------------------------------
  // 8. Cache Expiry & Mutation Invalidation
  // --------------------------------------------------------------------------
  await runTest(8, 'Cache Expiry & Mutation Invalidation', () => {
    let fakeNow = 100_000;
    const publicCache = new TtlReadCache<string>({
      defaultTtlMs: 5_000,
      scope: 'public',
      nowFn: () => fakeNow,
    });
    const privateCache = new TtlReadCache<string>({
      defaultTtlMs: 5_000,
      scope: 'private',
      nowFn: () => fakeNow,
    });

    publicCache.set('catalog:1', 'pub-v1');
    privateCache.set('uid:a:orders', 'priv-v1');
    privateCache.set('uid:a:ledger', 'priv-v2');

    // Hit before TTL
    fakeNow += 4_999;
    assert.equal(publicCache.get('catalog:1'), 'pub-v1');
    assert.equal(privateCache.get('uid:a:orders'), 'priv-v1');

    // Strict eviction at exact TTL boundary (now >= expiresAtMs)
    fakeNow += 1;
    assert.equal(publicCache.get('catalog:1'), undefined, 'Must evict at exact TTL expiry');
    assert.equal(privateCache.get('uid:a:orders'), undefined, 'Must evict private entry at expiry');

    // Immediate invalidation after mutation
    publicCache.set('catalog:1', 'pub-v2');
    publicCache.set('catalog:2', 'pub-v3');
    publicCache.invalidate('catalog:1');
    assert.equal(publicCache.get('catalog:1'), undefined);
    assert.equal(publicCache.get('catalog:2'), 'pub-v3');

    // Prefix invalidation
    privateCache.set('uid:a:p1', 'x');
    privateCache.set('uid:a:p2', 'y');
    privateCache.set('uid:b:p1', 'z');
    privateCache.invalidatePrefix('uid:a:');
    assert.equal(privateCache.get('uid:a:p1'), undefined);
    assert.equal(privateCache.get('uid:a:p2'), undefined);
    assert.equal(privateCache.get('uid:b:p1'), 'z');

    // Logout private cache cleanup clears private caches without wiping public caches
    clearAllPrivateReadCaches();
    assert.equal(privateCache.get('uid:b:p1'), undefined, 'Private cache must clear on logout');
    assert.equal(publicCache.get('catalog:2'), 'pub-v3', 'Public cache remains intact on logout');
  });

  // --------------------------------------------------------------------------
  // 9. Quota Circuit Breaker
  // --------------------------------------------------------------------------
  await runTest(9, 'Quota Circuit Breaker', async () => {
    resetQuotaCircuitBreaker();
    assert.equal(isQuotaCircuitOpen(), false);

    // Detecting quota error must trip breaker
    const quotaErr = new Error('resource-exhausted: Quota exceeded for free daily read units');
    assert.equal(isFirestoreQuotaError(quotaErr), true);
    assert.equal(isQuotaCircuitOpen(), true);

    // When breaker is open, paginated loaders return safely without hitting Firestore
    const [r1, r2, r3, r4, r5, r6, r7] = await Promise.all([
      fetchFranchisingOrdersPageForAdmin({ forceRefresh: true }),
      fetchFreelancingOrdersPageForAdmin({ forceRefresh: true }),
      fetchMyMobileRechargeOrdersPage({ uid: 'uid-test', forceRefresh: true }),
      fetchWebsiteOrdersPageForAdmin({ forceRefresh: true }),
      fetchStgOrdersPageForAdmin({ forceRefresh: true }),
      fetchSalesGuideLessonsPage({ forceRefresh: true }),
      fetchLearningVideosPage({ forceRefresh: true }),
    ]);

    for (const res of [r1, r2, r3, r4, r5, r6, r7]) {
      assert.deepEqual(res.items, []);
      assert.equal(res.nextCursor, null);
      assert.equal(res.hasMore, false);
    }
    // Public/user loaders report quotaBlocked=true immediately when circuit is open;
    // Admin-only loaders (r1, r2, r4, r5) reject unauthenticated callers before querying Firestore.
    for (const res of [r3, r6, r7]) {
      assert.equal(res.quotaBlocked, true, 'Loader must report quotaBlocked=true when circuit is open');
    }

    // Explicit trip & reset
    tripQuotaCircuitBreaker();
    assert.equal(isQuotaCircuitOpen(), true);
    resetQuotaCircuitBreaker();
    assert.equal(isQuotaCircuitOpen(), false);
  });

  // --------------------------------------------------------------------------
  // 10. Pagination Completeness & No Data Loss
  // --------------------------------------------------------------------------
  await runTest(10, 'Pagination Completeness & No Data Loss', () => {
    assert.equal(normalizeSafePageSize(undefined, 50, 10, 100), 50);
    assert.equal(normalizeSafePageSize(0, 50, 10, 100), 10);
    assert.equal(normalizeSafePageSize(999, 50, 10, 100), 100);
    assert.equal(normalizeSafePageSize(25.9, 50, 10, 100), 25);

    // Walk 137 synthetic records using pageSize = 50 -> 50 + 50 + 37 = 137 unique records, 0 loss, 0 overlap
    const allDocs = Array.from({ length: 137 }, (_, i) => ({
      id: `doc-${String(i + 1).padStart(3, '0')}`,
      seq: i + 1,
    }));

    const pageSize = 50;
    const collected: string[] = [];
    let startIdx = 0;
    let pageCount = 0;
    let hasMore = true;

    while (hasMore) {
      const windowDocs = allDocs.slice(startIdx, startIdx + pageSize + 1);
      const page = sliceCursorPageDocs(windowDocs, pageSize);
      pageCount += 1;
      collected.push(...page.pageDocs.map((d) => d.id));
      hasMore = page.hasMore;

      if (hasMore) {
        assert.equal(page.pageDocs.length, pageSize);
        assert.ok(page.nextCursor !== null);
        startIdx = allDocs.findIndex((d) => d.id === page.nextCursor!.id) + 1;
      } else {
        assert.equal(page.nextCursor, null);
      }
    }

    assert.equal(pageCount, 3, '137 records at pageSize=50 must take exactly 3 pages');
    assert.equal(collected.length, 137, 'All 137 records must be loaded with 0 data loss');
    assert.equal(new Set(collected).size, 137, 'Zero duplicate records across pages');
    assert.deepEqual(
      collected,
      allDocs.map((d) => d.id),
      'Ordering must be preserved identically across pages'
    );
  });

  // --------------------------------------------------------------------------
  // 11. Admin RBAC & User Isolation
  // --------------------------------------------------------------------------
  await runTest(11, 'Admin RBAC & User Isolation', async () => {
    resetQuotaCircuitBreaker();
    invalidateFranchisingReadCaches();

    // Unauthenticated / non-admin caller must be denied by fetchResellerWalletTransactionsPageForAdmin
    const nonAdminWalletPage = await fetchResellerWalletTransactionsPageForAdmin({
      resellerUid: 'target-reseller-uid',
    });
    assert.deepEqual(nonAdminWalletPage.items, [], 'Non-admin caller must receive empty wallet transaction page');
    assert.equal(nonAdminWalletPage.nextCursor, null);
    assert.equal(nonAdminWalletPage.hasMore, false);

    // Non-admin caller must be denied by fetchFranchisingOrdersPageForAdmin
    const nonAdminFranchisingPage = await fetchFranchisingOrdersPageForAdmin({
      forceRefresh: true,
    });
    assert.deepEqual(
      nonAdminFranchisingPage.items,
      [],
      'Non-admin caller must receive empty admin franchising orders page'
    );
    assert.equal(nonAdminFranchisingPage.nextCursor, null);
    assert.equal(nonAdminFranchisingPage.hasMore, false);

    // Verify firebaseClient hooks logout/account-switch cleanup into auth listener & signOutUser
    const fbClientSrc = readSrc('src/services/firebaseClient.ts');
    assert.ok(
      fbClientSrc.includes('clearPrivateSharedSubscriptionChannels()') &&
        fbClientSrc.includes('clearAllPrivateReadCaches()'),
      'firebaseClient.ts must clear private caches and private shared channels on auth change / logout'
    );
  });

  // --------------------------------------------------------------------------
  // 12. Existing Stability Regression (Core Untouched Boundaries)
  // --------------------------------------------------------------------------
  await runTest(12, 'Existing Stability Regression & Untouched Boundaries', () => {
    // Ensure firestore.rules and firestore.indexes.json exist and remain intact
    const rulesSrc = readSrc('firestore.rules');
    const indexesSrc = readSrc('firestore.indexes.json');
    assert.ok(rulesSrc.includes('driveOperators') && rulesSrc.includes('walletTransactions'));
    assert.ok(indexesSrc.includes('freelancingItems') && indexesSrc.includes('websiteOrders'));

    // Ensure core commerce & wallet services still export atomic functions untouched
    const adminServiceSrc = readSrc('src/services/adminService.ts');
    assert.ok(adminServiceSrc.includes('adminProcessWithdrawalRequestAtomically'));
    assert.ok(adminServiceSrc.includes('adminVerifyWalletDepositAtomically'));
    assert.ok(adminServiceSrc.includes('fetchAllProductsWithFallback'));

    // Ensure Drive Offer optimization files remain untouched & present
    const driveServiceSrc = readSrc('src/services/driveOfferService.ts');
    assert.ok(driveServiceSrc.includes('fetchDriveCatalogCached'));
  });

  // --------------------------------------------------------------------------
  // 13. Phase 2.1 — Franchising Admin Auth Rejects Ordinary Email-Verified Users
  // --------------------------------------------------------------------------
  await runTest(13, 'Phase 2.1: Franchising Auth Rejects Ordinary Email-Verified Users', () => {
    const franchisingSrc = readSrc('src/services/franchisingService.ts');
    assert.equal(
      /\|\|\s*user\.emailVerified/.test(franchisingSrc),
      false,
      'franchisingService.ts must NOT grant admin access via `|| user.emailVerified`'
    );
    assert.ok(
      franchisingSrc.includes('isCurrentFirebaseUserVerifiedSuperAdmin'),
      'franchisingService.ts must reuse isCurrentFirebaseUserVerifiedSuperAdmin()'
    );

    // Construct a structurally valid unexpired mock JWT (exp = now + 1 hour)
    const expSec = Math.floor(Date.now() / 1000) + 3600;
    const payloadB64 = Buffer.from(JSON.stringify({ exp: expSec })).toString('base64url');
    const mockValidJwt = `eyJhbGciOiJSUzI1NiJ9.${payloadB64}.sig`;

    const ordinaryVerifiedUser = {
      email: 'ordinary.reseller@gmail.com',
      emailVerified: true,
      stsTokenManager: { accessToken: mockValidJwt, expirationTime: expSec * 1000 },
    };
    const unverifiedAdminEmailUser = {
      email: BOOTSTRAPPED_OWNER_ADMIN_EMAIL,
      emailVerified: false,
      stsTokenManager: { accessToken: mockValidJwt, expirationTime: expSec * 1000 },
    };
    const expiredSuperAdminUser = {
      email: BOOTSTRAPPED_OWNER_ADMIN_EMAIL,
      emailVerified: true,
      stsTokenManager: { accessToken: '', expirationTime: Date.now() - 60_000 },
    };
    const validSuperAdminUser = {
      email: BOOTSTRAPPED_OWNER_ADMIN_EMAIL,
      emailVerified: true,
      stsTokenManager: { accessToken: mockValidJwt, expirationTime: expSec * 1000 },
    };

    assert.equal(isVerifiedAdminEmailForFranchising(null), false, 'Null user must be rejected');
    assert.equal(
      isVerifiedAdminEmailForFranchising(ordinaryVerifiedUser),
      false,
      'Ordinary user with verified email must be rejected'
    );
    assert.equal(
      isVerifiedAdminEmailForFranchising(unverifiedAdminEmailUser),
      false,
      'Admin email without emailVerified must be rejected'
    );
    assert.equal(
      isVerifiedAdminEmailForFranchising(expiredSuperAdminUser),
      false,
      'Super Admin with expired/missing token must be rejected'
    );
    assert.equal(
      isVerifiedAdminEmailForFranchising(validSuperAdminUser),
      true,
      'Verified Super Admin with unexpired token must pass'
    );
    assert.equal(isVerifiedSuperAdminUser(ordinaryVerifiedUser), false);
    assert.equal(isVerifiedSuperAdminUser(validSuperAdminUser), true);
  });

  // --------------------------------------------------------------------------
  // 14. Phase 2.1 — Three Admin Pagination Helpers Reject Unauthorized Callers
  // --------------------------------------------------------------------------
  await runTest(14, 'Phase 2.1: Admin Pagination Helpers Reject Unauthorized Users', async () => {
    resetQuotaCircuitBreaker();

    const freelancingSrc = readSrc('src/services/freelancingService.ts');
    const websiteSrc = readSrc('src/services/websiteManagementService.ts');
    const stgSrc = readSrc('src/services/stgService.ts');

    for (const [label, src, fnName] of [
      ['freelancingService.ts', freelancingSrc, 'fetchFreelancingOrdersPageForAdmin'],
      ['websiteManagementService.ts', websiteSrc, 'fetchWebsiteOrdersPageForAdmin'],
      ['stgService.ts', stgSrc, 'fetchStgOrdersPageForAdmin'],
    ] as const) {
      const idx = src.indexOf(`export async function ${fnName}`);
      assert.ok(idx > 0, `${label} must export ${fnName}`);
      const headerSlice = src.slice(idx, idx + 650);
      assert.ok(
        headerSlice.includes('isCurrentFirebaseUserVerifiedSuperAdmin()'),
        `${fnName} in ${label} must check isCurrentFirebaseUserVerifiedSuperAdmin() before querying`
      );
    }

    // Runtime check with no authenticated Super Admin (circuit closed): all 3 reject before Firestore
    const [fRes, wRes, sRes] = await Promise.all([
      fetchFreelancingOrdersPageForAdmin({ forceRefresh: true }),
      fetchWebsiteOrdersPageForAdmin({ forceRefresh: true }),
      fetchStgOrdersPageForAdmin({ forceRefresh: true }),
    ]);

    for (const res of [fRes, wRes, sRes]) {
      assert.deepEqual(res.items, []);
      assert.equal(res.nextCursor, null);
      assert.equal(res.hasMore, false);
      assert.equal(res.fromCache, false);
      assert.equal(res.quotaBlocked, false);
    }
  });

  // --------------------------------------------------------------------------
  // 15. Phase 2.1 — Case-Insensitive Private Channel & Targeted localStorage Cleanup
  // --------------------------------------------------------------------------
  await runTest(15, 'Phase 2.1: Private Channel & localStorage Cleanup on Logout/Switch', () => {
    resetQuotaCircuitBreaker();

    // Case-insensitive channel key classification
    assert.equal(isPrivateSharedChannelKey('query:notifications:recipientUid=uid-1'), true);
    assert.equal(isPrivateSharedChannelKey('query:reviews:authorUid=uid-1'), true);
    assert.equal(isPrivateSharedChannelKey('favorites:uid=uid-1'), true);
    assert.equal(isPrivateSharedChannelKey('query:orders:ownerUid=uid-1'), true);
    assert.equal(isPrivateSharedChannelKey('query:users:admin'), true);
    assert.equal(isPrivateSharedChannelKey('query:products:published'), false);
    assert.equal(isPrivateSharedChannelKey('referralSettings:config'), false);
    assert.equal(isPrivateSharedChannelKey('websitePackages:published'), false);

    // Runtime channel teardown verifies mixed-case keys are stopped while public keys survive
    let notifStops = 0;
    let reviewStops = 0;
    let favStops = 0;
    let publicStops = 0;

    const uNotif = createSharedMulticastSubscription<string[]>({
      key: 'query:notifications:recipientUid=user-alpha',
      onData: () => {},
      startListener: () => () => {
        notifStops += 1;
      },
    });
    const uReview = createSharedMulticastSubscription<string[]>({
      key: 'query:reviews:authorUid=user-alpha',
      onData: () => {},
      startListener: () => () => {
        reviewStops += 1;
      },
    });
    const uFav = createSharedMulticastSubscription<string[]>({
      key: 'favorites:uid=user-alpha',
      onData: () => {},
      startListener: () => () => {
        favStops += 1;
      },
    });
    const uPub = createSharedMulticastSubscription<string[]>({
      key: 'query:products:published:unit-cleanup-test',
      onData: () => {},
      startListener: () => () => {
        publicStops += 1;
      },
    });

    clearPrivateSharedSubscriptionChannels();
    assert.equal(notifStops, 1, 'recipientUid notifications channel must tear down on logout');
    assert.equal(reviewStops, 1, 'authorUid reviews channel must tear down on logout');
    assert.equal(favStops, 1, 'favorites:uid channel must tear down on logout');
    assert.equal(publicStops, 0, 'Public products channel must remain active');

    uNotif();
    uReview();
    uFav();
    uPub();
    assert.equal(publicStops, 1);

    // Targeted localStorage cleanup: removes ONLY known private/admin caches, preserves unrelated keys
    const store = new Map<string, string>([
      ['alfatiha_local_orders_cache_v1', '[{"orderId":"o1"}]'],
      ['alfatiha_mobile_recharge_overview_cache_v1', '{"total":10}'],
      ['alfatiha_admin_users_cache_v1', '[{"uid":"u1"}]'],
      ['alfatiha_admin_wallets_cache_v1', '[{"resellerUid":"u1"}]'],
      ['alfatiha_admin_withdrawals_cache_v1', '[]'],
      ['alfatiha_admin_support_tickets_cache_v1', '[]'],
      ['alfatiha_admin_extra_future_cache_v1', '[]'],
      ['alfatiha_admin_product_draft_v1', '{"name":"unsaved draft"}'],
      ['alfatiha_theme_preference', 'light'],
      ['unrelated_app_setting', 'keep-me'],
    ]);
    let clearCalled = false;
    const mockStorage = {
      get length() {
        return store.size;
      },
      key(index: number) {
        return Array.from(store.keys())[index] ?? null;
      },
      removeItem(key: string) {
        store.delete(key);
      },
      clear() {
        clearCalled = true;
        store.clear();
      },
    };

    assert.equal(isKnownPrivateLocalStorageCacheKey('alfatiha_local_orders_cache_v1'), true);
    assert.equal(isKnownPrivateLocalStorageCacheKey('alfatiha_admin_users_cache_v1'), true);
    assert.equal(isKnownPrivateLocalStorageCacheKey('alfatiha_admin_product_draft_v1'), false);
    assert.equal(isKnownPrivateLocalStorageCacheKey('alfatiha_theme_preference'), false);

    clearPrivateLocalStorageCaches(mockStorage);
    assert.equal(clearCalled, false, 'Cleanup must NEVER call localStorage.clear()');
    assert.equal(store.has('alfatiha_local_orders_cache_v1'), false);
    assert.equal(store.has('alfatiha_mobile_recharge_overview_cache_v1'), false);
    assert.equal(store.has('alfatiha_admin_users_cache_v1'), false);
    assert.equal(store.has('alfatiha_admin_wallets_cache_v1'), false);
    assert.equal(store.has('alfatiha_admin_withdrawals_cache_v1'), false);
    assert.equal(store.has('alfatiha_admin_support_tickets_cache_v1'), false);
    assert.equal(store.has('alfatiha_admin_extra_future_cache_v1'), false);
    assert.equal(store.get('alfatiha_admin_product_draft_v1'), '{"name":"unsaved draft"}');
    assert.equal(store.get('alfatiha_theme_preference'), 'light');
    assert.equal(store.get('unrelated_app_setting'), 'keep-me');

    // Safe when storage is null / unauthenticated
    assert.equal(clearPrivateLocalStorageCaches(null), 0);

    // Ensure firebaseClient invokes clearPrivateLocalStorageCaches in both signOutUser & auth listener
    const fbSrc = readSrc('src/services/firebaseClient.ts');
    assert.ok(
      fbSrc.includes('clearPrivateLocalStorageCaches()'),
      'firebaseClient.ts must call clearPrivateLocalStorageCaches() during logout/account switch'
    );
  });

  // --------------------------------------------------------------------------
  // 16. Phase 2.1 — Quota Circuit Breaker Blocks Affected HTTP Fallbacks
  // --------------------------------------------------------------------------
  await runTest(16, 'Phase 2.1: Quota Circuit Breaker Prevents HTTP Fallback Bypass', async () => {
    const originalFetch = globalThis.fetch;
    let fallbackFetchCalls = 0;

    globalThis.fetch = (async () => {
      fallbackFetchCalls += 1;
      throw new Error('Unexpected HTTP fallback fetch while quota circuit is open');
    }) as typeof fetch;

    try {
      tripQuotaCircuitBreaker();
      assert.equal(isQuotaCircuitOpen(), true);

      // 1) Referral settings fetch & subscribe must not hit /api/referral/settings
      const refSettings = await fetchReferralCommissionSettings();
      assert.ok(refSettings && typeof refSettings === 'object');
      let emittedRef = false;
      const uRef = subscribeToReferralCommissionSettings((s) => {
        if (s) emittedRef = true;
      });
      uRef();
      assert.equal(emittedRef, true);

      // 2) Franchising private secrets must not hit /api/admin/franchising/private-secrets
      const uSec = subscribeToSharedAdminFranchisingPrivateSecretsRaw(() => {});
      uSec();

      // 3) Freelancing internal notes must not hit /api/admin/freelancing/orders/internal-notes
      const uNotes = subscribeToAllFreelancingOrderInternalNotesForAdmin(() => {});
      uNotes();

      await new Promise((resolve) => setTimeout(resolve, 20));
      assert.equal(
        fallbackFetchCalls,
        0,
        'Zero HTTP fallback requests may fire while Firestore quota circuit breaker is open'
      );
    } finally {
      globalThis.fetch = originalFetch;
      resetQuotaCircuitBreaker();
    }

    // Static verification that onSnapshot error handlers short-circuit on quota errors before HTTP fallback
    const referralSrc = readSrc('src/services/referralService.ts');
    const franchisingSrc = readSrc('src/services/franchisingService.ts');
    const freelancingSrc = readSrc('src/services/freelancingService.ts');

    assert.ok(
      /if\s*\(\s*isFirestoreQuotaError\s*\(\s*err\s*\)\s*\|\|\s*isQuotaCircuitOpen\s*\(\s*\)\s*\)\s*\{\s*emit\s*\(\s*getInitial\s*\(\s*\)\s*\);\s*return;\s*\}/.test(
        referralSrc
      ),
      'referralService.ts must short-circuit fetchFallbackCoalesced on quota error'
    );
    assert.ok(
      /if\s*\(\s*isFirestoreQuotaError\s*\(\s*error\s*\)\s*\|\|\s*isQuotaCircuitOpen\s*\(\s*\)\s*\)\s*\{\s*emit\s*\(\s*getInitial\s*\(\s*\)\s*\);/.test(
        franchisingSrc
      ),
      'franchisingService.ts must short-circuit private-secrets HTTP fallback on quota error'
    );
    assert.ok(
      /if\s*\(\s*isFirestoreQuotaError\s*\(\s*error\s*\)\s*\|\|\s*isQuotaCircuitOpen\s*\(\s*\)\s*\)\s*\{\s*emit\s*\(\s*getInitial\s*\(\s*\)\s*\);/.test(
        freelancingSrc
      ),
      'freelancingService.ts must short-circuit internal-notes HTTP fallback on quota error'
    );
  });

  // --------------------------------------------------------------------------
  // 17. Phase 2.1 — Favorites Use One Shared Subscription Per Authenticated User
  // --------------------------------------------------------------------------
  await runTest(17, 'Phase 2.1: Favorites Single Shared Subscription Per Authenticated User', () => {
    resetQuotaCircuitBreaker();

    const freelancingViewSrc = readSrc('src/components/views/FreelancingView.tsx');
    const favoritesServiceSrc = readSrc('src/services/favoritesService.ts');
    const appSrc = readSrc('src/App.tsx');

    // FreelancingView must NOT open a duplicate subscribeToUserFavorites listener
    assert.equal(
      freelancingViewSrc.includes('subscribeToUserFavorites'),
      false,
      'FreelancingView.tsx must reuse App-level favoriteProductIds instead of subscribing separately'
    );
    assert.ok(
      appSrc.includes('<FreelancingView') && appSrc.includes('favoriteProductIds={favoriteProductIds}'),
      'App.tsx must pass favoriteProductIds prop to FreelancingView'
    );

    // favoritesService must back subscribeToUserFavoriteRecords with createSharedMulticastSubscription
    assert.ok(
      favoritesServiceSrc.includes('createSharedMulticastSubscription') &&
        favoritesServiceSrc.includes('key: `favorites:uid=${cleanUid}`') &&
        favoritesServiceSrc.includes('isQuotaCircuitOpen()'),
      'favoritesService.ts must use per-UID shared multicast subscription with quota circuit guard'
    );

    // Runtime multicast check: 2 subscribers for same UID open exactly 1 listener; logout isolates accounts
    let startsA = 0;
    let stopsA = 0;
    let pushA: (ids: string[]) => void = () => {};
    const received1: string[][] = [];
    const received2: string[][] = [];

    const unsub1 = createSharedMulticastSubscription<string[]>({
      key: 'favorites:uid=fav-user-A',
      getInitialValue: () => [],
      onData: (ids) => received1.push(ids),
      startListener: (emit) => {
        startsA += 1;
        pushA = emit;
        return () => {
          stopsA += 1;
        };
      },
    });
    const unsub2 = createSharedMulticastSubscription<string[]>({
      key: 'favorites:uid=fav-user-A',
      getInitialValue: () => [],
      onData: (ids) => received2.push(ids),
      startListener: () => {
        startsA += 1;
        return () => {
          stopsA += 1;
        };
      },
    });

    assert.equal(startsA, 1, 'Two Favorites subscribers for same UID must open only 1 listener');
    pushA(['prod-1', 'fl-2']);
    assert.deepEqual(received1[received1.length - 1], ['prod-1', 'fl-2']);
    assert.deepEqual(received2[received2.length - 1], ['prod-1', 'fl-2']);

    // Account switch tears down user A's favorites listener cleanly
    clearPrivateSharedSubscriptionChannels();
    assert.equal(stopsA, 1, 'Favorites listener for user A must stop on logout/account switch');
    assert.equal(getActiveSharedSubscriptionCount('favorites:uid=fav-user-A'), 0);

    unsub1();
    unsub2();
  });

  // --------------------------------------------------------------------------
  // 18. Phase 2.1 — Withdrawal Cache Invalidation Only After Successful Paid/Rejected
  // --------------------------------------------------------------------------
  await runTest(18, 'Phase 2.1: Withdrawal Cache Invalidates on Successful Paid/Rejected Only', async () => {
    const adminServiceSrc = readSrc('src/services/adminService.ts');
    const fnStart = adminServiceSrc.indexOf(
      'export async function adminProcessWithdrawalRequestAtomically'
    );
    assert.ok(fnStart > 0, 'adminProcessWithdrawalRequestAtomically must exist');
    const fnEnd = adminServiceSrc.indexOf(
      'export async function adminAdjustResellerWalletAtomically',
      fnStart
    );
    const fnBody = adminServiceSrc.slice(fnStart, fnEnd > fnStart ? fnEnd : fnStart + 8000);

    const txIdx = fnBody.indexOf('await runTransaction(');
    const invalidateIdx = fnBody.indexOf(
      'invalidateAdminResellerWalletTransactionsCache(request.resellerUid)'
    );
    assert.ok(txIdx > 0, 'runTransaction must exist inside adminProcessWithdrawalRequestAtomically');
    assert.ok(
      invalidateIdx > txIdx,
      'invalidateAdminResellerWalletTransactionsCache(request.resellerUid) must execute strictly AFTER runTransaction succeeds'
    );

    const guardSlice = fnBody.slice(Math.max(0, invalidateIdx - 90), invalidateIdx + 90);
    assert.ok(
      /if\s*\(\s*nextStatus\s*===\s*'paid'\s*\|\|\s*nextStatus\s*===\s*'rejected'\s*\)/.test(
        guardSlice
      ),
      'Cache invalidation must trigger strictly for Paid or Rejected withdrawal processing'
    );

    // Runtime check: failed withdrawal processing (unauthorized/unauthenticated) throws before invalidation
    let failedAsExpected = false;
    try {
      await adminProcessWithdrawalRequestAtomically({
        request: {
          requestId: 'wd-test-fail-1',
          resellerUid: 'reseller-uid-1',
          resellerName: 'Test Reseller',
          resellerEmail: 'test@example.com',
          resellerPhone: '01700000000',
          amountBdt: 500,
          paymentMethod: 'bkash',
          recipientMobile: '01700000000',
          maskedRecipientMobile: '017****0000',
          status: 'pending',
          ledgerTransactionId: 'txn-test-1',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        } as unknown as Parameters<typeof adminProcessWithdrawalRequestAtomically>[0]['request'],
        nextStatus: 'paid',
        adminNote: 'Test',
        paymentReference: 'TRX12345',
        manualPayoutConfirmed: true,
      });
    } catch {
      failedAsExpected = true;
    }
    assert.equal(failedAsExpected, true, 'Unauthorized withdrawal processing must fail safely');

    // Verify per-UID cache prefix isolation matches adminResellerWalletTxnsPageCache semantics
    const mockWalletTxnCache = new TtlReadCache<string>({
      defaultTtlMs: 30_000,
      scope: 'private',
    });
    mockWalletTxnCache.set('admin:walletTxns:reseller-A:size=50:cursor=first', 'page-a1');
    mockWalletTxnCache.set('admin:walletTxns:reseller-B:size=50:cursor=first', 'page-b1');
    mockWalletTxnCache.invalidatePrefix('admin:walletTxns:reseller-A:');
    assert.equal(
      mockWalletTxnCache.get('admin:walletTxns:reseller-A:size=50:cursor=first'),
      undefined,
      'Target reseller wallet transaction cache must be invalidated'
    );
    assert.equal(
      mockWalletTxnCache.get('admin:walletTxns:reseller-B:size=50:cursor=first'),
      'page-b1',
      'Other resellers wallet transaction cache must remain untouched'
    );
  });

  console.log('\n====================================================================');
  console.log(`ALL ${passedCount}/${totalCount} PHASE 2 & 2.1 LOCAL/UNIT/STATIC TESTS PASSED`);
  console.log('====================================================================');
}

runPhase2Tests().catch((error) => {
  console.error('\nPhase 2 test suite failed:', error);
  process.exit(1);
});
