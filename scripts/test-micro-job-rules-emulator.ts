/**
 * Direct Firestore Security Rules Emulator Test Suite — Micro Job Security Remediation
 *
 * Uses `@firebase/rules-unit-testing` against local Firestore Emulator ONLY
 * with synthetic demo project ID `demo-alfatiha-microjob-rules` (ZERO live Firebase traffic).
 *
 * Run via:
 *   firebase emulators:exec --only firestore --project demo-alfatiha-microjob-rules \
 *     "npx tsx scripts/test-micro-job-rules-emulator.ts"
 */

import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  writeBatch,
  runTransaction,
  collection,
  query,
  where,
} from 'firebase/firestore';

const DEMO_PROJECT_ID = 'demo-alfatiha-microjob-rules';
const SUPER_ADMIN_EMAIL = 'smhasibur01324@gmail.com';
const TINY_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

const NOW = '2026-11-20T04:00:00.000Z';
const LATER = '2026-11-20T04:05:00.000Z';

function buildValidPendingJob(overrides: Record<string, any> = {}) {
  return {
    jobId: 'MJ-11001-AAA111',
    numericJobId: 11001,
    resellerUid: 'reseller_a',
    resellerName: 'Reseller A',
    resellerEmail: 'reseller-a@example.com',
    title: 'কমলা ফল গণনার কাজ',
    jobLink: 'https://example.com/task-orange',
    imageUrl: TINY_PNG,
    descriptionHtml: '<p>কাজটি সঠিকভাবে সম্পন্ন করুন।</p>',
    descriptionText: 'কাজটি সঠিকভাবে সম্পন্ন করুন।',
    proofInstructions: 'স্ক্রিনশট ও ইউজারনেম জমা দিন',
    totalBudgetPoisha: 10000,
    companyChargePoisha: 200,
    netBudgetPoisha: 9800,
    rewardPerTaskPoisha: 50,
    totalPromisedPayoutPoisha: 100,
    remainingBudgetPoisha: 9800,
    totalBudgetBdt: 100,
    companyChargeBdt: 2,
    netBudgetBdt: 98,
    rewardPerTaskBdt: 0.5,
    remainingBudgetBdt: 98,
    jobLimit: 2,
    claimedTasksCount: 0,
    completedTasksCount: 0,
    remainingTasksCount: 2,
    status: 'pending',
    isPublished: false,
    termsAccepted: true,
    walletReservationStatus: 'manual_admin_verification_required',
    walletReservationTxnId: '',
    rejectionReason: '',
    adminNote: '',
    idempotencyKey: 'idem_valid_job_001',
    submittedAt: NOW,
    approvedAt: '',
    publishedAt: '',
    rejectedAt: '',
    pausedAt: '',
    createdAt: NOW,
    updatedAt: NOW,
    auditHistory: [
      {
        action: 'submitted',
        actorUid: 'reseller_a',
        actorEmail: 'reseller-a@example.com',
        at: NOW,
        note: 'Submitted',
      },
    ],
    ...overrides,
  };
}

function buildValidPublicJob(overrides: Record<string, any> = {}) {
  return {
    jobId: 'MJ-11001-AAA111',
    numericJobId: 11001,
    title: 'কমলা ফল গণনার কাজ',
    jobLink: 'https://example.com/task-orange',
    imageUrl: TINY_PNG,
    descriptionHtml: '<p>কাজটি সঠিকভাবে সম্পন্ন করুন।</p>',
    descriptionText: 'কাজটি সঠিকভাবে সম্পন্ন করুন।',
    proofInstructions: 'স্ক্রিনশট ও ইউজারনেম জমা দিন',
    rewardPerTaskPoisha: 50,
    rewardPerTaskBdt: 0.5,
    jobLimit: 2,
    claimedTasksCount: 0,
    completedTasksCount: 0,
    remainingTasksCount: 2,
    status: 'approved',
    isPublished: true,
    publishedAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function buildValidClaim(overrides: Record<string, any> = {}) {
  return {
    claimId: 'MJC-MJ-11001-AAA111-worker_1',
    jobId: 'MJ-11001-AAA111',
    numericJobId: 11001,
    jobTitle: 'কমলা ফল গণনার কাজ',
    jobLink: 'https://example.com/task-orange',
    resellerUid: 'reseller_a',
    workerUid: 'worker_1',
    workerName: 'Worker One',
    workerEmail: 'worker1@example.com',
    rewardPerTaskPoisha: 50,
    rewardPerTaskBdt: 0.5,
    status: 'claimed',
    payoutEligible: false,
    payoutStatus: 'not_eligible',
    proofText: '',
    proofUrl: '',
    proofImageUrl: '',
    rejectionReason: '',
    reviewNote: '',
    reviewedByUid: '',
    reviewedByEmail: '',
    reviewedAt: '',
    claimedAt: NOW,
    submittedAt: '',
    updatedAt: NOW,
    auditHistory: [
      {
        action: 'claimed',
        actorUid: 'worker_1',
        actorEmail: 'worker1@example.com',
        at: NOW,
      },
    ],
    ...overrides,
  };
}

let passed = 0;
let failed = 0;

async function runCheck(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  } catch (err: any) {
    failed += 1;
    console.error(`FAIL: ${name}`);
    console.error(`  -> ${err?.message || err}`);
  }
}

async function main() {
  const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
  const rules = fs.readFileSync(rulesPath, 'utf8');

  let testEnv: RulesTestEnvironment | null = null;
  try {
    testEnv = await initializeTestEnvironment({
      projectId: DEMO_PROJECT_ID,
      firestore: {
        rules,
      },
    });

    const seedBaseFixtures = async () => {
      await testEnv!.clearFirestore();
      await testEnv!.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        // Seed delegated admin doc in /admins/delegated_admin
        await setDoc(doc(db, 'admins', 'delegated_admin'), {
          uid: 'delegated_admin',
          email: 'delegated@alfatiha.test',
          role: 'admin',
          createdAt: NOW,
        });
        // Seed an approved job + sanitized public projection
        await setDoc(
          doc(db, 'microJobs', 'MJ-11001-AAA111'),
          buildValidPendingJob({
            status: 'approved',
            isPublished: true,
            approvedAt: NOW,
            publishedAt: NOW,
          })
        );
        await setDoc(doc(db, 'microJobsPublic', 'MJ-11001-AAA111'), buildValidPublicJob());
        // Seed a paused job (private only)
        await setDoc(
          doc(db, 'microJobs', 'MJ-11002-PAUSED'),
          buildValidPendingJob({
            jobId: 'MJ-11002-PAUSED',
            numericJobId: 11002,
            idempotencyKey: 'idem_paused_job_002',
            status: 'paused',
            isPublished: false,
            approvedAt: NOW,
            publishedAt: NOW,
            pausedAt: LATER,
          })
        );
        // Seed an exhausted job (remainingTasksCount: 0)
        await setDoc(
          doc(db, 'microJobs', 'MJ-11003-FULL00'),
          buildValidPendingJob({
            jobId: 'MJ-11003-FULL00',
            numericJobId: 11003,
            idempotencyKey: 'idem_full_job_003',
            status: 'approved',
            isPublished: true,
            claimedTasksCount: 2,
            remainingTasksCount: 0,
            remainingBudgetPoisha: 9700,
            remainingBudgetBdt: 97,
            approvedAt: NOW,
            publishedAt: NOW,
          })
        );
        // Seed a reseller wallet to verify zero regression
        await setDoc(doc(db, 'resellerWallets', 'worker_1'), {
          resellerUid: 'worker_1',
          balanceBdt: 0,
          pendingWithdrawalBdt: 0,
          totalEarnedBdt: 0,
          updatedAt: NOW,
        });
      });
    };

    const unauthDb = () => testEnv!.unauthenticatedContext().firestore();
    const resellerADb = () =>
      testEnv!.authenticatedContext('reseller_a', { email: 'reseller-a@example.com', email_verified: true }).firestore();
    const resellerBDb = () =>
      testEnv!.authenticatedContext('reseller_b', { email: 'reseller-b@example.com', email_verified: true }).firestore();
    const worker1Db = () =>
      testEnv!.authenticatedContext('worker_1', { email: 'worker1@example.com', email_verified: true }).firestore();
    const worker2Db = () =>
      testEnv!.authenticatedContext('worker_2', { email: 'worker2@example.com', email_verified: true }).firestore();
    const delegatedAdminDb = () =>
      testEnv!.authenticatedContext('delegated_admin', { email: 'delegated@alfatiha.test', email_verified: true }).firestore();
    const unverifiedSuperAdminDb = () =>
      testEnv!.authenticatedContext('super_admin_uid', { email: SUPER_ADMIN_EMAIL, email_verified: false }).firestore();
    const verifiedSuperAdminDb = () =>
      testEnv!.authenticatedContext('super_admin_uid', { email: SUPER_ADMIN_EMAIL, email_verified: true }).firestore();

    await seedBaseFixtures();

    await runCheck('1. Public/unauthenticated user CANNOT read private microJobs/{jobId} directly (HIGH-01)', async () => {
      await assertFails(getDoc(doc(unauthDb(), 'microJobs', 'MJ-11001-AAA111')));
      await assertFails(getDocs(collection(unauthDb(), 'microJobs')));
      await assertFails(getDoc(doc(worker1Db(), 'microJobs', 'MJ-11001-AAA111')));
    });

    await runCheck('2. Public user CAN read sanitized microJobsPublic/{jobId} with zero PII/financial fields (HIGH-01)', async () => {
      const snap = await assertSucceeds(getDoc(doc(unauthDb(), 'microJobsPublic', 'MJ-11001-AAA111')));
      const data = snap.data()!;
      assert.equal(data.jobId, 'MJ-11001-AAA111');
      assert.equal('resellerUid' in data, false);
      assert.equal('resellerEmail' in data, false);
      assert.equal('resellerName' in data, false);
      assert.equal('totalBudgetPoisha' in data, false);
      assert.equal('companyChargePoisha' in data, false);
      assert.equal('auditHistory' in data, false);
      await assertSucceeds(getDocs(collection(unauthDb(), 'microJobsPublic')));
    });

    await runCheck('3. Unauthenticated, worker, reseller, or delegated admin CANNOT write microJobsPublic/{jobId}', async () => {
      const payload = buildValidPublicJob({ jobId: 'MJ-99999-FAKE' });
      await assertFails(setDoc(doc(unauthDb(), 'microJobsPublic', 'MJ-99999-FAKE'), payload));
      await assertFails(setDoc(doc(worker1Db(), 'microJobsPublic', 'MJ-99999-FAKE'), payload));
      await assertFails(setDoc(doc(resellerADb(), 'microJobsPublic', 'MJ-99999-FAKE'), payload));
      await assertFails(setDoc(doc(delegatedAdminDb(), 'microJobsPublic', 'MJ-99999-FAKE'), payload));
    });

    await runCheck('4. Non-approved/unpublished/exhausted or PII-polluted doc CANNOT be written to microJobsPublic even by Super Admin', async () => {
      await assertFails(
        setDoc(
          doc(verifiedSuperAdminDb(), 'microJobsPublic', 'MJ-11002-PAUSED'),
          buildValidPublicJob({ jobId: 'MJ-11002-PAUSED', status: 'paused', isPublished: false })
        )
      );
      await assertFails(
        setDoc(
          doc(verifiedSuperAdminDb(), 'microJobsPublic', 'MJ-11003-FULL00'),
          buildValidPublicJob({ jobId: 'MJ-11003-FULL00', claimedTasksCount: 2, remainingTasksCount: 0 })
        )
      );
      // Extra private field (resellerEmail) must be rejected by strict 18-field schema
      await assertFails(
        setDoc(
          doc(verifiedSuperAdminDb(), 'microJobsPublic', 'MJ-11001-AAA111'),
          buildValidPublicJob({ resellerEmail: 'leak@example.com' })
        )
      );
    });

    await runCheck('5. Reseller CANNOT create microJobs with wrong 2% charge, mismatched BDT/poisha, forged resellerUid, approved status, reserved wallet, or missing idempotency (HIGH-03)', async () => {
      const db = resellerADb();
      // 5a: Wrong 2% company charge (0 instead of 200)
      const batchBadFee = writeBatch(db);
      batchBadFee.set(doc(db, 'microJobIdempotency', 'MJIDEM-idem_bad_fee_01'), {
        idemId: 'MJIDEM-idem_bad_fee_01',
        actorUid: 'reseller_a',
        jobId: 'MJ-20001-BADFEE',
        requestFingerprint: 'fp_12345678',
        createdAt: NOW,
      });
      batchBadFee.set(
        doc(db, 'microJobs', 'MJ-20001-BADFEE'),
        buildValidPendingJob({
          jobId: 'MJ-20001-BADFEE',
          idempotencyKey: 'idem_bad_fee_01',
          companyChargePoisha: 0,
          companyChargeBdt: 0,
          netBudgetPoisha: 10000,
          netBudgetBdt: 100,
          remainingBudgetPoisha: 10000,
          remainingBudgetBdt: 100,
        })
      );
      await assertFails(batchBadFee.commit());

      // 5b: Forged resellerUid
      const batchForge = writeBatch(db);
      batchForge.set(doc(db, 'microJobIdempotency', 'MJIDEM-idem_forge_uid_01'), {
        idemId: 'MJIDEM-idem_forge_uid_01',
        actorUid: 'reseller_a',
        jobId: 'MJ-20002-FORGED',
        requestFingerprint: 'fp_12345678',
        createdAt: NOW,
      });
      batchForge.set(
        doc(db, 'microJobs', 'MJ-20002-FORGED'),
        buildValidPendingJob({
          jobId: 'MJ-20002-FORGED',
          idempotencyKey: 'idem_forge_uid_01',
          resellerUid: 'reseller_b',
        })
      );
      await assertFails(batchForge.commit());

      // 5c: Auto-approved / walletReservationStatus='reserved'
      const batchReserved = writeBatch(db);
      batchReserved.set(doc(db, 'microJobIdempotency', 'MJIDEM-idem_reserved_01'), {
        idemId: 'MJIDEM-idem_reserved_01',
        actorUid: 'reseller_a',
        jobId: 'MJ-20003-RESRVD',
        requestFingerprint: 'fp_12345678',
        createdAt: NOW,
      });
      batchReserved.set(
        doc(db, 'microJobs', 'MJ-20003-RESRVD'),
        buildValidPendingJob({
          jobId: 'MJ-20003-RESRVD',
          idempotencyKey: 'idem_reserved_01',
          walletReservationStatus: 'reserved',
        })
      );
      await assertFails(batchReserved.commit());

      // 5d: Missing paired idempotency doc
      await assertFails(
        setDoc(
          doc(db, 'microJobs', 'MJ-20004-NOIDEM'),
          buildValidPendingJob({ jobId: 'MJ-20004-NOIDEM', idempotencyKey: 'idem_missing_lock_01' })
        )
      );

      // 5e: Legitimate paired create MUST SUCCEED
      const batchGood = writeBatch(db);
      batchGood.set(doc(db, 'microJobIdempotency', 'MJIDEM-idem_good_job_01'), {
        idemId: 'MJIDEM-idem_good_job_01',
        actorUid: 'reseller_a',
        jobId: 'MJ-20005-GOOD01',
        requestFingerprint: 'fp_12345678',
        createdAt: NOW,
      });
      batchGood.set(
        doc(db, 'microJobs', 'MJ-20005-GOOD01'),
        buildValidPendingJob({ jobId: 'MJ-20005-GOOD01', idempotencyKey: 'idem_good_job_01' })
      );
      await assertSucceeds(batchGood.commit());
    });

    await runCheck('6 & 7. Delegated /admins/{uid} AND unverified Super Admin CANNOT moderate microJobs or microJobClaims (HIGH-02)', async () => {
      const approvePayload = {
        status: 'approved',
        isPublished: true,
        approvedAt: LATER,
        publishedAt: LATER,
        updatedAt: LATER,
      };
      await assertFails(updateDoc(doc(delegatedAdminDb(), 'microJobs', 'MJ-20005-GOOD01'), approvePayload));
      await assertFails(deleteDoc(doc(delegatedAdminDb(), 'microJobs', 'MJ-20005-GOOD01')));
      await assertFails(updateDoc(doc(unverifiedSuperAdminDb(), 'microJobs', 'MJ-20005-GOOD01'), approvePayload));
      await assertFails(getDocs(collection(delegatedAdminDb(), 'microJobs')));
    });

    await runCheck('8. Verified Super Admin CAN approve pending job + sync microJobsPublic (HIGH-02 + MED-04)', async () => {
      const db = verifiedSuperAdminDb();
      const batch = writeBatch(db);
      batch.update(doc(db, 'microJobs', 'MJ-20005-GOOD01'), {
        status: 'approved',
        isPublished: true,
        approvedAt: LATER,
        publishedAt: LATER,
        updatedAt: LATER,
      });
      batch.set(
        doc(db, 'microJobsPublic', 'MJ-20005-GOOD01'),
        buildValidPublicJob({ jobId: 'MJ-20005-GOOD01', publishedAt: LATER, updatedAt: LATER })
      );
      await assertSucceeds(batch.commit());

      // Super Admin CANNOT mutate financial fields after approval (MED-04)
      await assertFails(
        updateDoc(doc(db, 'microJobs', 'MJ-20005-GOOD01'), {
          totalBudgetPoisha: 20000,
          companyChargePoisha: 400,
          netBudgetPoisha: 19600,
          remainingBudgetPoisha: 19600,
          totalBudgetBdt: 200,
          companyChargeBdt: 4,
          netBudgetBdt: 196,
          remainingBudgetBdt: 196,
          updatedAt: LATER,
        })
      );
    });

    await runCheck('9. Worker CANNOT self-claim own job by spoofing resellerUid (CRIT-01)', async () => {
      const db = resellerADb();
      const batch = writeBatch(db);
      batch.set(
        doc(db, 'microJobClaims', 'MJC-MJ-11001-AAA111-reseller_a'),
        buildValidClaim({
          claimId: 'MJC-MJ-11001-AAA111-reseller_a',
          resellerUid: 'fake_other_owner',
          workerUid: 'reseller_a',
          auditHistory: [{ action: 'claimed', actorUid: 'reseller_a', actorEmail: 'reseller-a@example.com', at: NOW }],
        })
      );
      batch.update(doc(db, 'microJobs', 'MJ-11001-AAA111'), {
        claimedTasksCount: 1,
        remainingTasksCount: 1,
        remainingBudgetPoisha: 9750,
        remainingBudgetBdt: 97.5,
        updatedAt: LATER,
      });
      await assertFails(batch.commit());
    });

    await runCheck('10. Worker CANNOT inflate rewardPerTaskPoisha or forge jobTitle/jobLink on claim create (CRIT-01)', async () => {
      const db = worker1Db();
      const batch = writeBatch(db);
      batch.set(
        doc(db, 'microJobClaims', 'MJC-MJ-11001-AAA111-worker_1'),
        buildValidClaim({
          rewardPerTaskPoisha: 999900,
          rewardPerTaskBdt: 9999,
        })
      );
      batch.update(doc(db, 'microJobs', 'MJ-11001-AAA111'), {
        claimedTasksCount: 1,
        remainingTasksCount: 1,
        remainingBudgetPoisha: 9750,
        remainingBudgetBdt: 97.5,
        updatedAt: LATER,
      });
      await assertFails(batch.commit());
    });

    await runCheck('11. Worker CANNOT create standalone claim without atomically updating microJobs (CRIT-01)', async () => {
      await assertFails(
        setDoc(doc(worker1Db(), 'microJobClaims', 'MJC-MJ-11001-AAA111-worker_1'), buildValidClaim())
      );
    });

    await runCheck('12. Worker CANNOT claim a paused or exhausted job (CRIT-01)', async () => {
      const db = worker1Db();
      // Paused job
      const bPaused = writeBatch(db);
      bPaused.set(
        doc(db, 'microJobClaims', 'MJC-MJ-11002-PAUSED-worker_1'),
        buildValidClaim({
          claimId: 'MJC-MJ-11002-PAUSED-worker_1',
          jobId: 'MJ-11002-PAUSED',
          numericJobId: 11002,
        })
      );
      bPaused.update(doc(db, 'microJobs', 'MJ-11002-PAUSED'), {
        claimedTasksCount: 1,
        remainingTasksCount: 1,
        remainingBudgetPoisha: 9750,
        remainingBudgetBdt: 97.5,
        updatedAt: LATER,
      });
      await assertFails(bPaused.commit());

      // Exhausted job
      const bFull = writeBatch(db);
      bFull.set(
        doc(db, 'microJobClaims', 'MJC-MJ-11003-FULL00-worker_1'),
        buildValidClaim({
          claimId: 'MJC-MJ-11003-FULL00-worker_1',
          jobId: 'MJ-11003-FULL00',
          numericJobId: 11003,
        })
      );
      await assertFails(bFull.commit());
    });

    await runCheck('13. Worker CANNOT prematurely mark job completed/unpublished when remainingTasksCount > 0 (CRIT-02)', async () => {
      const db = worker1Db();
      const batch = writeBatch(db);
      batch.set(doc(db, 'microJobClaims', 'MJC-MJ-11001-AAA111-worker_1'), buildValidClaim());
      batch.update(doc(db, 'microJobs', 'MJ-11001-AAA111'), {
        claimedTasksCount: 1,
        remainingTasksCount: 1,
        remainingBudgetPoisha: 9750,
        remainingBudgetBdt: 97.5,
        status: 'completed',
        isPublished: false,
        updatedAt: LATER,
      });
      await assertFails(batch.commit());
    });

    await runCheck('14. Worker CANNOT corrupt remainingBudgetBdt during atomic claim (CRIT-02)', async () => {
      const db = worker1Db();
      const batch = writeBatch(db);
      batch.set(doc(db, 'microJobClaims', 'MJC-MJ-11001-AAA111-worker_1'), buildValidClaim());
      batch.update(doc(db, 'microJobs', 'MJ-11001-AAA111'), {
        claimedTasksCount: 1,
        remainingTasksCount: 1,
        remainingBudgetPoisha: 9750,
        remainingBudgetBdt: 0, // corrupted!
        status: 'approved',
        isPublished: true,
        updatedAt: LATER,
      });
      await assertFails(batch.commit());
    });

    await runCheck('15. Valid atomic worker claim succeeds, and ALL direct client worker microJobClaims updates (including backdated submittedAt/autoApproveAt) are BLOCKED (Phase 1)', async () => {
      const db = worker1Db();
      const validClaimBatch = writeBatch(db);
      validClaimBatch.set(doc(db, 'microJobClaims', 'MJC-MJ-11001-AAA111-worker_1'), buildValidClaim());
      validClaimBatch.update(doc(db, 'microJobs', 'MJ-11001-AAA111'), {
        claimedTasksCount: 1,
        remainingTasksCount: 1,
        remainingBudgetPoisha: 9750,
        remainingBudgetBdt: 97.5,
        status: 'approved',
        isPublished: true,
        updatedAt: LATER,
      });
      await assertSucceeds(validClaimBatch.commit());

      const claimRef = doc(db, 'microJobClaims', 'MJC-MJ-11001-AAA111-worker_1');
      // 15a: Tampering with jobLink -> MUST FAIL
      await assertFails(
        updateDoc(claimRef, {
          jobLink: 'https://phishing.evil/steal',
          proofText: 'Completed task validly',
          proofUrl: '',
          proofImageUrl: '',
          status: 'submitted_pending_verification',
          payoutEligible: false,
          payoutStatus: 'not_eligible',
          submittedAt: LATER,
          updatedAt: LATER,
          auditHistory: [
            ...buildValidClaim().auditHistory,
            { action: 'proof_submitted', actorUid: 'worker_1', actorEmail: 'worker1@example.com', at: LATER },
          ],
        })
      );

      // 15b: Self-approving / setting payoutEligible: true -> MUST FAIL
      await assertFails(
        updateDoc(claimRef, {
          proofText: 'Self approve attempt',
          status: 'verified_pending_payout',
          payoutEligible: true,
          payoutStatus: 'awaiting_future_payout_system',
          submittedAt: LATER,
          updatedAt: LATER,
          auditHistory: [
            ...buildValidClaim().auditHistory,
            { action: 'proof_submitted', actorUid: 'worker_1', actorEmail: 'worker1@example.com', at: LATER },
          ],
        })
      );

      // 15c: Direct worker backdated submittedAt/autoApproveAt proof submission -> MUST FAIL
      await assertFails(
        updateDoc(claimRef, {
          proofText: 'Backdated auto-approve attack',
          proofUrl: 'https://example.com/proof-1',
          proofImageUrl: TINY_PNG,
          status: 'submitted_pending_verification',
          payoutEligible: false,
          payoutStatus: 'not_eligible',
          submittedAt: '2020-01-01T00:00:00.000Z',
          autoApproveAt: '2020-01-02T00:00:00.000Z',
          updatedAt: LATER,
          auditHistory: [
            ...buildValidClaim().auditHistory,
            { action: 'proof_submitted', actorUid: 'worker_1', actorEmail: 'worker1@example.com', at: LATER },
          ],
        })
      );

      // 15d: Even a normal-looking direct worker proof update MUST FAIL (must go through trusted server Admin SDK)
      await assertFails(
        updateDoc(claimRef, {
          proofText: 'Username @worker_1 completed task',
          proofUrl: 'https://example.com/proof-1',
          proofImageUrl: TINY_PNG,
          status: 'submitted_pending_verification',
          payoutEligible: false,
          payoutStatus: 'not_eligible',
          submittedAt: LATER,
          updatedAt: LATER,
          auditHistory: [
            ...buildValidClaim().auditHistory,
            { action: 'proof_submitted', actorUid: 'worker_1', actorEmail: 'worker1@example.com', at: LATER },
          ],
        })
      );

      // Seed server-authoritative proof submission via Admin bypass so downstream Super Admin review checks run
      await testEnv!.withSecurityRulesDisabled(async (ctx) => {
        await updateDoc(doc(ctx.firestore(), 'microJobClaims', 'MJC-MJ-11001-AAA111-worker_1'), {
          proofText: 'Username @worker_1 completed task',
          proofUrl: 'https://example.com/proof-1',
          proofImageUrl: TINY_PNG,
          status: 'submitted_pending_verification',
          payoutEligible: false,
          payoutStatus: 'not_eligible',
          submittedAt: LATER,
          autoApproveAt: '2026-11-21T04:05:00.000Z',
          updatedAt: LATER,
          auditHistory: [
            ...buildValidClaim().auditHistory,
            { action: 'proof_submitted', actorUid: 'worker_1', actorEmail: 'worker1@example.com', at: LATER },
          ],
        });
      });

      // 15e: Editing proof after submission -> MUST FAIL
      await assertFails(
        updateDoc(claimRef, {
          proofText: 'Tampered after submission',
          updatedAt: '2026-11-20T04:10:00.000Z',
          auditHistory: [
            ...buildValidClaim().auditHistory,
            { action: 'proof_submitted', actorUid: 'worker_1', actorEmail: 'worker1@example.com', at: LATER },
            { action: 'proof_submitted', actorUid: 'worker_1', actorEmail: 'worker1@example.com', at: '2026-11-20T04:10:00.000Z' },
          ],
        })
      );
    });

    await runCheck('16. Reseller CANNOT read worker microJobClaims PII (MED-02)', async () => {
      await assertFails(getDoc(doc(resellerADb(), 'microJobClaims', 'MJC-MJ-11001-AAA111-worker_1')));
      await assertFails(
        getDocs(query(collection(resellerADb(), 'microJobClaims'), where('resellerUid', '==', 'reseller_a')))
      );
      // Worker CAN read own claim; Verified Super Admin CAN read all claims
      await assertSucceeds(getDoc(doc(worker1Db(), 'microJobClaims', 'MJC-MJ-11001-AAA111-worker_1')));
      await assertSucceeds(getDoc(doc(verifiedSuperAdminDb(), 'microJobClaims', 'MJC-MJ-11001-AAA111-worker_1')));
      // Delegated admin CANNOT read or approve claim
      await assertFails(getDoc(doc(delegatedAdminDb(), 'microJobClaims', 'MJC-MJ-11001-AAA111-worker_1')));
    });

    await runCheck('17. Attacker CANNOT create microJobIdempotency pointing to an existing job or another reseller job (MED-03)', async () => {
      await assertFails(
        setDoc(doc(worker2Db(), 'microJobIdempotency', 'MJIDEM-poison_existing_01'), {
          idemId: 'MJIDEM-poison_existing_01',
          actorUid: 'worker_2',
          jobId: 'MJ-11001-AAA111',
          requestFingerprint: 'fp_poison_01',
          createdAt: NOW,
        })
      );
    });

    await runCheck('18. Final atomic claim transitions job to completed, Verified Super Admin approves claim, and wallet remains protected', async () => {
      // Worker 2 claims slot 2/2 -> transitions job to completed + isPublished: false
      const w2Db = worker2Db();
      const w2Batch = writeBatch(w2Db);
      w2Batch.set(
        doc(w2Db, 'microJobClaims', 'MJC-MJ-11001-AAA111-worker_2'),
        buildValidClaim({
          claimId: 'MJC-MJ-11001-AAA111-worker_2',
          workerUid: 'worker_2',
          workerName: 'Worker Two',
          workerEmail: 'worker2@example.com',
          auditHistory: [{ action: 'claimed', actorUid: 'worker_2', actorEmail: 'worker2@example.com', at: LATER }],
        })
      );
      w2Batch.update(doc(w2Db, 'microJobs', 'MJ-11001-AAA111'), {
        claimedTasksCount: 2,
        remainingTasksCount: 0,
        remainingBudgetPoisha: 9700,
        remainingBudgetBdt: 97,
        status: 'completed',
        isPublished: false,
        updatedAt: LATER,
      });
      await assertSucceeds(w2Batch.commit());

      // Verified Super Admin approves Worker 1's submitted claim & increments completedTasksCount on completed job
      const saDb = verifiedSuperAdminDb();
      const approveBatch = writeBatch(saDb);
      approveBatch.update(doc(saDb, 'microJobClaims', 'MJC-MJ-11001-AAA111-worker_1'), {
        status: 'verified_pending_payout',
        payoutEligible: true,
        payoutStatus: 'awaiting_future_payout_system',
        rejectionReason: '',
        reviewNote: 'Verified cleanly',
        reviewedByUid: 'super_admin_uid',
        reviewedByEmail: SUPER_ADMIN_EMAIL,
        reviewedAt: LATER,
        updatedAt: LATER,
        auditHistory: [
          ...buildValidClaim().auditHistory,
          { action: 'proof_submitted', actorUid: 'worker_1', actorEmail: 'worker1@example.com', at: LATER },
          { action: 'approved', actorUid: 'super_admin_uid', actorEmail: SUPER_ADMIN_EMAIL, at: LATER },
        ],
      });
      approveBatch.update(doc(saDb, 'microJobs', 'MJ-11001-AAA111'), {
        completedTasksCount: 1,
        updatedAt: LATER,
      });
      await assertSucceeds(approveBatch.commit());

      // Regression check: Worker CANNOT directly credit own wallet
      await assertFails(
        updateDoc(doc(worker1Db(), 'resellerWallets', 'worker_1'), {
          balanceBdt: 5000,
        })
      );
    });

    await runCheck('19. Worker CANNOT replay an existing claim to decrement parent job counters again (!exists guard)', async () => {
      // Seed an approved job with 3 slots and an already-claimed doc for worker_1
      await testEnv!.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(
          doc(db, 'microJobs', 'MJ-11009-REPLAY'),
          buildValidPendingJob({
            jobId: 'MJ-11009-REPLAY',
            numericJobId: 11009,
            idempotencyKey: 'idem_replay_job_009',
            jobLimit: 3,
            totalPromisedPayoutPoisha: 150,
            claimedTasksCount: 1,
            remainingTasksCount: 2,
            remainingBudgetPoisha: 9750,
            remainingBudgetBdt: 97.5,
            status: 'approved',
            isPublished: true,
            approvedAt: NOW,
            publishedAt: NOW,
          })
        );
        await setDoc(
          doc(db, 'microJobClaims', 'MJC-MJ-11009-REPLAY-worker_1'),
          buildValidClaim({
            claimId: 'MJC-MJ-11009-REPLAY-worker_1',
            jobId: 'MJ-11009-REPLAY',
            numericJobId: 11009,
          })
        );
      });

      // Worker 1 tries to update microJobs/MJ-11009-REPLAY again while MJC-MJ-11009-REPLAY-worker_1 already exists
      await assertFails(
        updateDoc(doc(worker1Db(), 'microJobs', 'MJ-11009-REPLAY'), {
          claimedTasksCount: 2,
          remainingTasksCount: 1,
          remainingBudgetPoisha: 9700,
          remainingBudgetBdt: 97,
          status: 'approved',
          isPublished: true,
          updatedAt: LATER,
        })
      );
    });

    await runCheck('20. Real Firestore runTransaction() atomic worker claim succeeds within Rules access-call & expression limits', async () => {
      // Worker 2 atomically claims MJ-11009-REPLAY using real runTransaction (proves getAfter/existsAfter in transactions)
      const w2Db = worker2Db();
      await assertSucceeds(
        runTransaction(w2Db, async (tx) => {
          const claimRef = doc(w2Db, 'microJobClaims', 'MJC-MJ-11009-REPLAY-worker_2');
          const jobRef = doc(w2Db, 'microJobs', 'MJ-11009-REPLAY');
          // Worker can check non-existence of own deterministic claim doc inside tx
          const existingClaim = await tx.get(claimRef);
          assert.equal(existingClaim.exists(), false);
          tx.set(
            claimRef,
            buildValidClaim({
              claimId: 'MJC-MJ-11009-REPLAY-worker_2',
              jobId: 'MJ-11009-REPLAY',
              numericJobId: 11009,
              workerUid: 'worker_2',
              workerName: 'Worker Two',
              workerEmail: 'worker2@example.com',
              auditHistory: [{ action: 'claimed', actorUid: 'worker_2', actorEmail: 'worker2@example.com', at: LATER }],
            })
          );
          tx.update(jobRef, {
            claimedTasksCount: 2,
            remainingTasksCount: 1,
            remainingBudgetPoisha: 9700,
            remainingBudgetBdt: 97,
            status: 'approved',
            isPublished: true,
            updatedAt: LATER,
          });
        })
      );
    });

    await runCheck('21. Unauthorized status/publication/delete mutations blocked (reopen completed/rejected, delete with claims, reseller self-update)', async () => {
      const saDb = verifiedSuperAdminDb();
      // 21a: Super Admin CANNOT reopen a completed job
      await assertFails(
        updateDoc(doc(saDb, 'microJobs', 'MJ-11001-AAA111'), {
          status: 'approved',
          isPublished: true,
          updatedAt: LATER,
        })
      );
      // 21b: Super Admin CANNOT delete a job with claimedTasksCount > 0
      await assertFails(deleteDoc(doc(saDb, 'microJobs', 'MJ-11001-AAA111')));
      // 21c: Super Admin CAN delete a pending/paused job with 0 claims and unreserved wallet
      await assertSucceeds(deleteDoc(doc(saDb, 'microJobs', 'MJ-11002-PAUSED')));
      // 21d: Reseller CANNOT update own microJobs doc directly
      await assertFails(
        updateDoc(doc(resellerADb(), 'microJobs', 'MJ-20005-GOOD01'), {
          title: 'Hacked title by reseller',
          updatedAt: LATER,
        })
      );
    });

    await runCheck('22. Cross-reseller private microJobs isolation (Reseller B CANNOT read Reseller A private job; Reseller A CAN read own)', async () => {
      await assertSucceeds(getDoc(doc(resellerADb(), 'microJobs', 'MJ-20005-GOOD01')));
      await assertSucceeds(
        getDocs(query(collection(resellerADb(), 'microJobs'), where('resellerUid', '==', 'reseller_a')))
      );
      await assertFails(getDoc(doc(resellerBDb(), 'microJobs', 'MJ-20005-GOOD01')));
      await assertFails(
        getDocs(query(collection(resellerBDb(), 'microJobs'), where('resellerUid', '==', 'reseller_a')))
      );
    });

    await runCheck('23. Idempotency lock squatting, mismatched idemId, and lock mutation/deletion ALL blocked', async () => {
      const dbA = resellerADb();
      // 23a: Standalone idempotency lock without paired microJobs creation -> FAIL
      await assertFails(
        setDoc(doc(dbA, 'microJobIdempotency', 'MJIDEM-squat_no_job_01'), {
          idemId: 'MJIDEM-squat_no_job_01',
          actorUid: 'reseller_a',
          jobId: 'MJ-88888-NOJOB1',
          requestFingerprint: 'fp_squat_01',
          createdAt: NOW,
        })
      );
      // 23b: Batch with mismatched idemId vs job.idempotencyKey -> FAIL
      const mismatchBatch = writeBatch(dbA);
      mismatchBatch.set(doc(dbA, 'microJobIdempotency', 'MJIDEM-wrong_key_0001'), {
        idemId: 'MJIDEM-wrong_key_0001',
        actorUid: 'reseller_a',
        jobId: 'MJ-88889-MISMATCH',
        requestFingerprint: 'fp_mismatch_01',
        createdAt: NOW,
      });
      mismatchBatch.set(
        doc(dbA, 'microJobs', 'MJ-88889-MISMATCH'),
        buildValidPendingJob({
          jobId: 'MJ-88889-MISMATCH',
          idempotencyKey: 'right_key_0001',
        })
      );
      await assertFails(mismatchBatch.commit());
      // 23c: Existing lock cannot be updated or deleted even by Super Admin
      await assertFails(
        updateDoc(doc(verifiedSuperAdminDb(), 'microJobIdempotency', 'MJIDEM-idem_good_job_01'), {
          jobId: 'MJ-HACKED',
        })
      );
      await assertFails(deleteDoc(doc(verifiedSuperAdminDb(), 'microJobIdempotency', 'MJIDEM-idem_good_job_01')));
    });

    await runCheck('24. Claim privacy, non-existence probing block, auditHistory immutability, self-review block, and rejection-reason enforcement', async () => {
      // 24a: Reseller CANNOT probe non-existent claim of another worker (returns PERMISSION_DENIED)
      await assertFails(getDoc(doc(resellerADb(), 'microJobClaims', 'MJC-MJ-20005-GOOD01-worker_1')));

      // 24b: Worker CANNOT truncate auditHistory when submitting proof (must be old.size() + 1)
      await assertFails(
        updateDoc(doc(worker2Db(), 'microJobClaims', 'MJC-MJ-11001-AAA111-worker_2'), {
          proofText: 'Proof with truncated audit',
          proofUrl: '',
          proofImageUrl: '',
          status: 'submitted_pending_verification',
          payoutEligible: false,
          payoutStatus: 'not_eligible',
          submittedAt: LATER,
          updatedAt: LATER,
          auditHistory: [{ action: 'proof_submitted', actorUid: 'worker_2', actorEmail: 'worker2@example.com', at: LATER }],
        })
      );

      // Seed server-authoritative proof submission for worker_2 so we can test Super Admin reject rules
      await testEnv!.withSecurityRulesDisabled(async (ctx) => {
        await updateDoc(doc(ctx.firestore(), 'microJobClaims', 'MJC-MJ-11001-AAA111-worker_2'), {
          proofText: 'Worker 2 valid submission text',
          proofUrl: '',
          proofImageUrl: '',
          status: 'submitted_pending_verification',
          payoutEligible: false,
          payoutStatus: 'not_eligible',
          submittedAt: LATER,
          autoApproveAt: '2026-11-21T04:05:00.000Z',
          updatedAt: LATER,
          auditHistory: [
            { action: 'claimed', actorUid: 'worker_2', actorEmail: 'worker2@example.com', at: LATER },
            { action: 'proof_submitted', actorUid: 'worker_2', actorEmail: 'worker2@example.com', at: LATER },
          ],
        });
      });

      const saDb = verifiedSuperAdminDb();
      // 24c: Super Admin CANNOT reject claim with empty or <3 char rejectionReason
      await assertFails(
        updateDoc(doc(saDb, 'microJobClaims', 'MJC-MJ-11001-AAA111-worker_2'), {
          status: 'rejected',
          payoutEligible: false,
          payoutStatus: 'ineligible_rejected',
          rejectionReason: 'no',
          reviewNote: '',
          reviewedByUid: 'super_admin_uid',
          reviewedByEmail: SUPER_ADMIN_EMAIL,
          reviewedAt: LATER,
          updatedAt: LATER,
          auditHistory: [
            { action: 'claimed', actorUid: 'worker_2', actorEmail: 'worker2@example.com', at: LATER },
            { action: 'proof_submitted', actorUid: 'worker_2', actorEmail: 'worker2@example.com', at: LATER },
            { action: 'rejected', actorUid: 'super_admin_uid', actorEmail: SUPER_ADMIN_EMAIL, at: LATER },
          ],
        })
      );

      // 24d: Super Admin CANNOT tamper with worker's proofText during review
      await assertFails(
        updateDoc(doc(saDb, 'microJobClaims', 'MJC-MJ-11001-AAA111-worker_2'), {
          proofText: 'Altered by admin',
          status: 'rejected',
          payoutEligible: false,
          payoutStatus: 'ineligible_rejected',
          rejectionReason: 'Invalid screenshot proof',
          reviewNote: '',
          reviewedByUid: 'super_admin_uid',
          reviewedByEmail: SUPER_ADMIN_EMAIL,
          reviewedAt: LATER,
          updatedAt: LATER,
          auditHistory: [
            { action: 'claimed', actorUid: 'worker_2', actorEmail: 'worker2@example.com', at: LATER },
            { action: 'proof_submitted', actorUid: 'worker_2', actorEmail: 'worker2@example.com', at: LATER },
            { action: 'rejected', actorUid: 'super_admin_uid', actorEmail: SUPER_ADMIN_EMAIL, at: LATER },
          ],
        })
      );

      // 24e: Super Admin CAN reject with valid >=3 char reason, and CANNOT re-approve rejected claim
      await assertSucceeds(
        updateDoc(doc(saDb, 'microJobClaims', 'MJC-MJ-11001-AAA111-worker_2'), {
          status: 'rejected',
          payoutEligible: false,
          payoutStatus: 'ineligible_rejected',
          rejectionReason: 'Invalid screenshot proof',
          reviewNote: 'Missing username',
          reviewedByUid: 'super_admin_uid',
          reviewedByEmail: SUPER_ADMIN_EMAIL,
          reviewedAt: LATER,
          updatedAt: LATER,
          auditHistory: [
            { action: 'claimed', actorUid: 'worker_2', actorEmail: 'worker2@example.com', at: LATER },
            { action: 'proof_submitted', actorUid: 'worker_2', actorEmail: 'worker2@example.com', at: LATER },
            { action: 'rejected', actorUid: 'super_admin_uid', actorEmail: SUPER_ADMIN_EMAIL, at: LATER },
          ],
        })
      );
      await assertFails(
        updateDoc(doc(saDb, 'microJobClaims', 'MJC-MJ-11001-AAA111-worker_2'), {
          status: 'verified_pending_payout',
          payoutEligible: true,
          payoutStatus: 'awaiting_future_payout_system',
          rejectionReason: '',
          reviewNote: 'Trying to override reject',
          reviewedByUid: 'super_admin_uid',
          reviewedByEmail: SUPER_ADMIN_EMAIL,
          reviewedAt: LATER,
          updatedAt: LATER,
          auditHistory: [
            { action: 'claimed', actorUid: 'worker_2', actorEmail: 'worker2@example.com', at: LATER },
            { action: 'proof_submitted', actorUid: 'worker_2', actorEmail: 'worker2@example.com', at: LATER },
            { action: 'rejected', actorUid: 'super_admin_uid', actorEmail: SUPER_ADMIN_EMAIL, at: LATER },
            { action: 'approved', actorUid: 'super_admin_uid', actorEmail: SUPER_ADMIN_EMAIL, at: LATER },
          ],
        })
      );

      // 24f: Verified Super Admin CANNOT self-review own submitted claim
      await testEnv!.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(
          doc(ctx.firestore(), 'microJobClaims', 'MJC-MJ-20005-GOOD01-super_admin_uid'),
          buildValidClaim({
            claimId: 'MJC-MJ-20005-GOOD01-super_admin_uid',
            jobId: 'MJ-20005-GOOD01',
            workerUid: 'super_admin_uid',
            workerName: 'Super Admin',
            workerEmail: SUPER_ADMIN_EMAIL,
            status: 'submitted_pending_verification',
            proofText: 'Self-submitted proof',
            submittedAt: LATER,
            auditHistory: [
              { action: 'claimed', actorUid: 'super_admin_uid', actorEmail: SUPER_ADMIN_EMAIL, at: NOW },
              { action: 'proof_submitted', actorUid: 'super_admin_uid', actorEmail: SUPER_ADMIN_EMAIL, at: LATER },
            ],
          })
        );
      });
      await assertFails(
        updateDoc(doc(saDb, 'microJobClaims', 'MJC-MJ-20005-GOOD01-super_admin_uid'), {
          status: 'verified_pending_payout',
          payoutEligible: true,
          payoutStatus: 'awaiting_future_payout_system',
          rejectionReason: '',
          reviewNote: 'Self-approval attempt',
          reviewedByUid: 'super_admin_uid',
          reviewedByEmail: SUPER_ADMIN_EMAIL,
          reviewedAt: LATER,
          updatedAt: LATER,
          auditHistory: [
            { action: 'claimed', actorUid: 'super_admin_uid', actorEmail: SUPER_ADMIN_EMAIL, at: NOW },
            { action: 'proof_submitted', actorUid: 'super_admin_uid', actorEmail: SUPER_ADMIN_EMAIL, at: LATER },
            { action: 'approved', actorUid: 'super_admin_uid', actorEmail: SUPER_ADMIN_EMAIL, at: LATER },
          ],
        })
      );

      // 24g: Nobody (including Verified Super Admin) can delete a claim
      await assertFails(deleteDoc(doc(saDb, 'microJobClaims', 'MJC-MJ-11001-AAA111-worker_1')));
    });

    await runCheck('25. Wallet & payout protection: Worker/Reseller CANNOT forge walletTransactions or resellerWallets', async () => {
      await assertFails(
        setDoc(doc(worker1Db(), 'walletTransactions', 'WTXN-FORGED-001'), {
          id: 'WTXN-FORGED-001',
          resellerUid: 'worker_1',
          type: 'credit',
          amountBdt: 500,
          createdAt: LATER,
        })
      );
      await assertFails(
        setDoc(doc(resellerADb(), 'resellerWallets', 'reseller_a'), {
          resellerUid: 'reseller_a',
          balanceBdt: 99999,
          pendingWithdrawalBdt: 0,
          totalEarnedBdt: 99999,
          updatedAt: LATER,
        })
      );
    });

    await runCheck('26. Super Admin pending budget edit, pause/resume with microJobsPublic sync, and job reject reason enforcement', async () => {
      const saDb = verifiedSuperAdminDb();
      // Seed a fresh pending job to test pending budget edit + rejection
      await testEnv!.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(
          doc(ctx.firestore(), 'microJobs', 'MJ-20010-EDIT01'),
          buildValidPendingJob({
            jobId: 'MJ-20010-EDIT01',
            numericJobId: 20010,
            idempotencyKey: 'idem_edit_job_010',
          })
        );
      });
      // 26a: Super Admin CAN edit pending job budget with exact 2% charge (৳200 -> ৳4 charge, ৳196 net)
      await assertSucceeds(
        updateDoc(doc(saDb, 'microJobs', 'MJ-20010-EDIT01'), {
          totalBudgetPoisha: 20000,
          companyChargePoisha: 400,
          netBudgetPoisha: 19600,
          remainingBudgetPoisha: 19600,
          totalBudgetBdt: 200,
          companyChargeBdt: 4,
          netBudgetBdt: 196,
          remainingBudgetBdt: 196,
          updatedAt: LATER,
        })
      );
      // 26b: Super Admin CANNOT reject pending job without >=3 char reason
      await assertFails(
        updateDoc(doc(saDb, 'microJobs', 'MJ-20010-EDIT01'), {
          status: 'rejected',
          isPublished: false,
          rejectionReason: '',
          rejectedAt: LATER,
          updatedAt: LATER,
        })
      );
      // 26c: Super Admin CAN reject pending job with >=3 char reason, and CANNOT reopen rejected job
      await assertSucceeds(
        updateDoc(doc(saDb, 'microJobs', 'MJ-20010-EDIT01'), {
          status: 'rejected',
          isPublished: false,
          rejectionReason: 'Duplicate spam link',
          rejectedAt: LATER,
          updatedAt: LATER,
        })
      );
      await assertFails(
        updateDoc(doc(saDb, 'microJobs', 'MJ-20010-EDIT01'), {
          status: 'approved',
          isPublished: true,
          approvedAt: LATER,
          publishedAt: LATER,
          updatedAt: LATER,
        })
      );
      // 26d: Super Admin CAN pause approved MJ-20005-GOOD01 & delete microJobsPublic, then resume & restore microJobsPublic
      const pauseBatch = writeBatch(saDb);
      pauseBatch.update(doc(saDb, 'microJobs', 'MJ-20005-GOOD01'), {
        status: 'paused',
        isPublished: false,
        pausedAt: LATER,
        updatedAt: LATER,
      });
      pauseBatch.delete(doc(saDb, 'microJobsPublic', 'MJ-20005-GOOD01'));
      await assertSucceeds(pauseBatch.commit());

      const resumeBatch = writeBatch(saDb);
      resumeBatch.update(doc(saDb, 'microJobs', 'MJ-20005-GOOD01'), {
        status: 'approved',
        isPublished: true,
        updatedAt: LATER,
      });
      resumeBatch.set(
        doc(saDb, 'microJobsPublic', 'MJ-20005-GOOD01'),
        buildValidPublicJob({ jobId: 'MJ-20005-GOOD01', publishedAt: LATER, updatedAt: LATER })
      );
      await assertSucceeds(resumeBatch.commit());
    });

    await runCheck('27. Reseller CANNOT forge ZiniPay paid paymentStatus or paymentInvoiceId on direct microJobs create', async () => {
      const db = resellerADb();
      const forgedBatch = writeBatch(db);
      forgedBatch.set(doc(db, 'microJobIdempotency', 'MJIDEM-idem_forge_pay_01'), {
        idemId: 'MJIDEM-idem_forge_pay_01',
        actorUid: 'reseller_a',
        jobId: 'MJ-20011-FORGEP',
        requestFingerprint: 'fp_forge_pay_01',
        createdAt: NOW,
      });
      forgedBatch.set(
        doc(db, 'microJobs', 'MJ-20011-FORGEP'),
        buildValidPendingJob({
          jobId: 'MJ-20011-FORGEP',
          idempotencyKey: 'idem_forge_pay_01',
          paymentStatus: 'paid_via_zinipay',
          paymentInvoiceId: 'ZINI-FORGED-001',
          paymentRef: 'MJZPAY-FORGED-001',
          paidAt: NOW,
        })
      );
      await assertFails(forgedBatch.commit());
    });

    await runCheck('28. Worker CANNOT forge status=paid, walletTxnId, autoApproved, or >3 / unsafe proofImages on microJobClaims', async () => {
      // Seed fresh approved job for worker_1 & worker_2
      await testEnv!.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(
          doc(ctx.firestore(), 'microJobs', 'MJ-20012-MULTI1'),
          buildValidPendingJob({
            jobId: 'MJ-20012-MULTI1',
            numericJobId: 20012,
            idempotencyKey: 'idem_multi_012',
            jobLimit: 2,
            status: 'approved',
            isPublished: true,
            approvedAt: NOW,
            publishedAt: NOW,
          })
        );
      });

      const w1Db = worker1Db();
      // 28a: Forged claim create with status='paid' / walletTxnId -> MUST FAIL
      const forgedClaimBatch = writeBatch(w1Db);
      forgedClaimBatch.set(
        doc(w1Db, 'microJobClaims', 'MJC-MJ-20012-MULTI1-worker_1'),
        buildValidClaim({
          claimId: 'MJC-MJ-20012-MULTI1-worker_1',
          jobId: 'MJ-20012-MULTI1',
          numericJobId: 20012,
          status: 'paid',
          walletTxnId: 'MJPAY-FORGED',
          autoApproved: true,
          reviewedByRole: 'owner',
        })
      );
      forgedClaimBatch.update(doc(w1Db, 'microJobs', 'MJ-20012-MULTI1'), {
        claimedTasksCount: 1,
        remainingTasksCount: 1,
        remainingBudgetPoisha: 9750,
        remainingBudgetBdt: 97.5,
        status: 'approved',
        isPublished: true,
        updatedAt: LATER,
      });
      await assertFails(forgedClaimBatch.commit());

      // 28b: Legitimate atomic claim succeeds
      const okBatch = writeBatch(w1Db);
      okBatch.set(
        doc(w1Db, 'microJobClaims', 'MJC-MJ-20012-MULTI1-worker_1'),
        buildValidClaim({
          claimId: 'MJC-MJ-20012-MULTI1-worker_1',
          jobId: 'MJ-20012-MULTI1',
          numericJobId: 20012,
        })
      );
      okBatch.update(doc(w1Db, 'microJobs', 'MJ-20012-MULTI1'), {
        claimedTasksCount: 1,
        remainingTasksCount: 1,
        remainingBudgetPoisha: 9750,
        remainingBudgetBdt: 97.5,
        status: 'approved',
        isPublished: true,
        updatedAt: LATER,
      });
      await assertSucceeds(okBatch.commit());

      const claimRef = doc(w1Db, 'microJobClaims', 'MJC-MJ-20012-MULTI1-worker_1');
      // 28c: Submitting >3 proofImages -> MUST FAIL
      await assertFails(
        updateDoc(claimRef, {
          proofText: 'Too many screenshots',
          proofUrl: '',
          proofImageUrl: TINY_PNG,
          proofImages: [TINY_PNG, TINY_PNG, TINY_PNG, TINY_PNG],
          autoApproveAt: '2026-11-21T04:05:00.000Z',
          status: 'submitted_pending_verification',
          payoutEligible: false,
          payoutStatus: 'not_eligible',
          submittedAt: LATER,
          updatedAt: LATER,
          auditHistory: [
            ...buildValidClaim().auditHistory,
            { action: 'proof_submitted', actorUid: 'worker_1', actorEmail: 'worker1@example.com', at: LATER },
          ],
        })
      );

      // 28d: Submitting unsafe MIME/protocol in proofImages -> MUST FAIL
      await assertFails(
        updateDoc(claimRef, {
          proofText: 'Unsafe proof image',
          proofUrl: '',
          proofImageUrl: TINY_PNG,
          proofImages: ['javascript:alert(1)'],
          autoApproveAt: '2026-11-21T04:05:00.000Z',
          status: 'submitted_pending_verification',
          payoutEligible: false,
          payoutStatus: 'not_eligible',
          submittedAt: LATER,
          updatedAt: LATER,
          auditHistory: [
            ...buildValidClaim().auditHistory,
            { action: 'proof_submitted', actorUid: 'worker_1', actorEmail: 'worker1@example.com', at: LATER },
          ],
        })
      );

      // 28e: Worker attempting to set walletTxnId or autoApproved=true on proof submit -> MUST FAIL
      await assertFails(
        updateDoc(claimRef, {
          proofText: 'Forging payout fields',
          proofUrl: '',
          proofImageUrl: TINY_PNG,
          proofImages: [TINY_PNG],
          autoApproveAt: '2026-11-21T04:05:00.000Z',
          autoApproved: true,
          walletTxnId: 'MJPAY-FAKE-1',
          status: 'submitted_pending_verification',
          payoutEligible: false,
          payoutStatus: 'not_eligible',
          submittedAt: LATER,
          updatedAt: LATER,
          auditHistory: [
            ...buildValidClaim().auditHistory,
            { action: 'proof_submitted', actorUid: 'worker_1', actorEmail: 'worker1@example.com', at: LATER },
          ],
        })
      );

      // 28f: Even a well-formed direct worker proof update with 3 proofImages + autoApproveAt MUST FAIL (server-only proof submission)
      await assertFails(
        updateDoc(claimRef, {
          proofText: 'Valid three screenshots proof',
          proofUrl: 'https://example.com/proof-multi',
          proofImageUrl: TINY_PNG,
          proofImages: [TINY_PNG, TINY_PNG, TINY_PNG],
          autoApproveAt: '2026-11-21T04:05:00.000Z',
          status: 'submitted_pending_verification',
          payoutEligible: false,
          payoutStatus: 'not_eligible',
          submittedAt: LATER,
          updatedAt: LATER,
          auditHistory: [
            ...buildValidClaim().auditHistory,
            { action: 'proof_submitted', actorUid: 'worker_1', actorEmail: 'worker1@example.com', at: LATER },
          ],
        })
      );
    });

    await runCheck('29. microJobNotifications strict recipient isolation, Super-Admin-only create, read-only toggle, and no delete', async () => {
      const validNotif = {
        notifId: 'MJN-notif-worker1-001',
        recipientUid: 'worker_1',
        audience: 'worker',
        eventType: 'proof_submitted',
        titleBn: 'প্রুফ জমা হয়েছে',
        titleEn: 'Proof submitted',
        messageBn: 'আপনার প্রুফ সফলভাবে জমা হয়েছে।',
        messageEn: 'Your proof was submitted successfully.',
        jobId: 'MJ-20012-MULTI1',
        claimId: 'MJC-MJ-20012-MULTI1-worker_1',
        read: false,
        createdAt: NOW,
        updatedAt: NOW,
      };

      // Non-admin CANNOT create notification
      await assertFails(setDoc(doc(worker1Db(), 'microJobNotifications', validNotif.notifId), validNotif));
      await assertFails(setDoc(doc(resellerADb(), 'microJobNotifications', validNotif.notifId), validNotif));
      await assertFails(setDoc(doc(delegatedAdminDb(), 'microJobNotifications', validNotif.notifId), validNotif));

      // Verified Super Admin CAN create valid notification
      await assertSucceeds(setDoc(doc(verifiedSuperAdminDb(), 'microJobNotifications', validNotif.notifId), validNotif));

      // Recipient CAN read own notification; other users CANNOT
      await assertSucceeds(getDoc(doc(worker1Db(), 'microJobNotifications', validNotif.notifId)));
      await assertSucceeds(
        getDocs(query(collection(worker1Db(), 'microJobNotifications'), where('recipientUid', '==', 'worker_1')))
      );
      await assertFails(getDoc(doc(worker2Db(), 'microJobNotifications', validNotif.notifId)));
      await assertFails(getDoc(doc(resellerADb(), 'microJobNotifications', validNotif.notifId)));
      await assertFails(
        getDocs(query(collection(worker2Db(), 'microJobNotifications'), where('recipientUid', '==', 'worker_1')))
      );

      // Recipient CAN toggle ONLY read + updatedAt
      await assertSucceeds(
        updateDoc(doc(worker1Db(), 'microJobNotifications', validNotif.notifId), {
          read: true,
          updatedAt: LATER,
        })
      );

      // Recipient CANNOT tamper with message/recipientUid/eventType
      await assertFails(
        updateDoc(doc(worker1Db(), 'microJobNotifications', validNotif.notifId), {
          read: true,
          messageEn: 'Tampered',
          updatedAt: LATER,
        })
      );

      // Another user CANNOT toggle recipient's notification
      await assertFails(
        updateDoc(doc(worker2Db(), 'microJobNotifications', validNotif.notifId), {
          read: false,
          updatedAt: LATER,
        })
      );

      // Nobody can delete notification
      await assertFails(deleteDoc(doc(worker1Db(), 'microJobNotifications', validNotif.notifId)));
      await assertFails(deleteDoc(doc(verifiedSuperAdminDb(), 'microJobNotifications', validNotif.notifId)));
    });

    await runCheck('30. Full Manual Payment Job Post + coverImageMeta succeeds under 1000-expression limit and blocks forged approval', async () => {
      await testEnv!.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, 'users', 'reseller_a'), {
          uid: 'reseller_a',
          email: 'reseller-a@example.com',
          accountStatus: 'active',
        });
        await setDoc(doc(db, 'stgSettings', 'platform_project_availability'), {
          settingId: 'platform_project_availability',
          deliveryChargeBdt: 0,
          projects: { job_post: { enabled: true }, micro_job: { enabled: true } },
          updatedAt: NOW,
        });
      });

      const db = resellerADb();
      const manualBatch = writeBatch(db);
      manualBatch.set(doc(db, 'microJobIdempotency', 'MJIDEM-mj_manual_full_001'), {
        idemId: 'MJIDEM-mj_manual_full_001',
        actorUid: 'reseller_a',
        jobId: 'MJ-20030-MANUAL',
        requestFingerprint: 'fp_manual_full_001',
        createdAt: NOW,
      });
      manualBatch.set(
        doc(db, 'microJobs', 'MJ-20030-MANUAL'),
        buildValidPendingJob({
          jobId: 'MJ-20030-MANUAL',
          numericJobId: 20030,
          idempotencyKey: 'mj_manual_full_001',
          imageUrl: 'https://example.com/uploads/micro-job-covers/reseller_a/cover1.webp',
          paymentMode: 'manual',
          paymentStatus: 'awaiting_admin_verification',
          manualPaymentMethod: 'bkash',
          manualPaymentNumber: '01712345678',
          manualTransactionId: 'TRX99887766',
          manualPaymentScreenshotUrl: 'https://example.com/uploads/micro-job-covers/reseller_a/pay1.webp',
          manualPaymentStatus: 'pending_verification',
          coverImageMeta: {
            url: 'https://example.com/uploads/micro-job-covers/reseller_a/cover1.webp',
            storagePath: 'micro_job_covers/reseller_a/cover1.webp',
            contentType: 'image/webp',
            sizeBytes: 15256,
          },
        })
      );
      await assertSucceeds(manualBatch.commit());

      // Forged manualPaymentStatus = 'approved' on create MUST FAIL
      const forgedManualBatch = writeBatch(db);
      forgedManualBatch.set(doc(db, 'microJobIdempotency', 'MJIDEM-mj_manual_forge_002'), {
        idemId: 'MJIDEM-mj_manual_forge_002',
        actorUid: 'reseller_a',
        jobId: 'MJ-20031-FORGEM',
        requestFingerprint: 'fp_manual_forge_002',
        createdAt: NOW,
      });
      forgedManualBatch.set(
        doc(db, 'microJobs', 'MJ-20031-FORGEM'),
        buildValidPendingJob({
          jobId: 'MJ-20031-FORGEM',
          numericJobId: 20031,
          idempotencyKey: 'mj_manual_forge_002',
          paymentMode: 'manual',
          paymentStatus: 'awaiting_admin_verification',
          manualPaymentMethod: 'bkash',
          manualPaymentNumber: '01712345678',
          manualTransactionId: 'TRX99887767',
          manualPaymentScreenshotUrl: 'https://example.com/uploads/micro-job-covers/reseller_a/pay1.webp',
          manualPaymentStatus: 'approved',
        })
      );
      await assertFails(forgedManualBatch.commit());

      // Super Admin verifying manual payment + approving job MUST SUCCEED
      const saDb = verifiedSuperAdminDb();
      const approveManualBatch = writeBatch(saDb);
      approveManualBatch.update(doc(saDb, 'microJobs', 'MJ-20030-MANUAL'), {
        status: 'approved',
        isPublished: true,
        paymentStatus: 'manual_payment_verified',
        manualPaymentStatus: 'approved',
        manualPaymentVerifiedAt: LATER,
        manualPaymentVerifiedByUid: 'super_admin_uid',
        manualPaymentVerifiedByEmail: SUPER_ADMIN_EMAIL,
        approvedAt: LATER,
        publishedAt: LATER,
        updatedAt: LATER,
      });
      approveManualBatch.set(
        doc(saDb, 'microJobsPublic', 'MJ-20030-MANUAL'),
        buildValidPublicJob({
          jobId: 'MJ-20030-MANUAL',
          numericJobId: 20030,
          imageUrl: 'https://example.com/uploads/micro-job-covers/reseller_a/cover1.webp',
          publishedAt: LATER,
          updatedAt: LATER,
        })
      );
      await assertSucceeds(approveManualBatch.commit());
    });
  } finally {
    if (testEnv) {
      await testEnv.cleanup();
    }
  }

  console.log(`\nMicro Job Firestore Rules Emulator Suite: ${passed} passed, ${failed} failed.`);
  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Fatal error in test-micro-job-rules-emulator:', err);
  process.exit(1);
});
