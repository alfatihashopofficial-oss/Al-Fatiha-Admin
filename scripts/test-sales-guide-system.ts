import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  SALES_GUIDE_CATEGORIES,
  STARTER_SALES_GUIDE_LESSONS,
} from '../src/data/salesGuideStarterContent';
import {
  filterSalesGuideLessons,
  getAdjacentLessons,
  mergeSalesGuideCategories,
  mergeSalesGuideLessons,
} from '../src/services/salesGuideService';

function runSalesGuideVerification() {
  // 1. Verify exact 10 categories in exact order and Firestore field limits
  assert.equal(SALES_GUIDE_CATEGORIES.length, 10, 'Must have exactly 10 Sales Guide categories');

  const expectedOrder = [
    {
      id: 'organic-marketing',
      numberLabel: '01',
      titleBn: 'কীভাবে করব — অর্গানিক মার্কেটিং',
    },
    {
      id: 'facebook-page',
      numberLabel: '02',
      titleBn: 'কীভাবে করব — ফেসবুক পেজ মার্কেটিং',
    },
    {
      id: 'facebook-group',
      numberLabel: '03',
      titleBn: 'কীভাবে করব — ফেসবুক গ্রুপ মার্কেটিং',
    },
    {
      id: 'paid-marketing',
      numberLabel: '04',
      titleBn: 'কীভাবে করব — পেইড মার্কেটিং',
    },
    {
      id: 'facebook-ads',
      numberLabel: '05',
      titleBn: 'কীভাবে করব — ফেসবুক অ্যাডস কৌশল',
    },
    {
      id: 'boosting-strategy',
      numberLabel: '06',
      titleBn: 'কীভাবে করব — বুস্টিং স্ট্র্যাটেজি',
    },
    {
      id: 'content-caption',
      numberLabel: '07',
      titleBn: 'কীভাবে করব — প্রোডাক্ট কনটেন্ট ও ক্যাপশন রাইটিং',
    },
    {
      id: 'customer-communication',
      numberLabel: '08',
      titleBn: 'কীভাবে করব — কাস্টমার কমিউনিকেশন',
    },
    {
      id: 'order-conversion',
      numberLabel: '09',
      titleBn: 'কীভাবে করব — অর্ডার কনভার্সন',
    },
    {
      id: 'increasing-sales',
      numberLabel: '10',
      titleBn: 'কীভাবে করব — বিক্রয় বৃদ্ধি ও রিটেনশন',
    },
  ];

  expectedOrder.forEach((exp, idx) => {
    const cat = SALES_GUIDE_CATEGORIES[idx];
    assert.equal(cat.id, exp.id);
    assert.equal(cat.orderNumber, exp.numberLabel);
    assert.equal(cat.titleBn, exp.titleBn);
    assert.ok(cat.titleBn.length >= 2 && cat.titleBn.length <= 200, `${cat.id}: titleBn length out of bounds`);
    assert.ok((cat.shortTitleBn || '').length <= 120, `${cat.id}: shortTitleBn > 120`);
    assert.ok(cat.titleEn.length >= 2 && cat.titleEn.length <= 120, `${cat.id}: titleEn length out of bounds`);
    assert.ok(cat.taglineBn.length >= 2 && cat.taglineBn.length <= 400, `${cat.id}: taglineBn length out of bounds`);
  });

  // 2. Verify all 115 lessons across 10 categories (25 in Cat-08, 10 each in the other 9)
  assert.equal(
    STARTER_SALES_GUIDE_LESSONS.length,
    115,
    `Expected exactly 115 starter lessons, found ${STARTER_SALES_GUIDE_LESSONS.length}`
  );

  const seenLessonIds = new Set<string>();
  for (const cat of SALES_GUIDE_CATEGORIES) {
    const catLessons = STARTER_SALES_GUIDE_LESSONS.filter((l) => l.categoryId === cat.id);
    if (cat.id === 'customer-communication') {
      assert.equal(
        catLessons.length,
        25,
        `Category ${cat.id} must have 25 separate lessons, found ${catLessons.length}`
      );
    } else {
      assert.equal(
        catLessons.length,
        10,
        `Category ${cat.id} must have 10 lessons, found ${catLessons.length}`
      );
    }
  }

  for (const lesson of STARTER_SALES_GUIDE_LESSONS) {
    assert.ok(lesson.lessonId.length >= 3 && lesson.lessonId.length <= 128, 'lessonId required');
    assert.ok(!seenLessonIds.has(lesson.lessonId), `Duplicate lessonId: ${lesson.lessonId}`);
    seenLessonIds.add(lesson.lessonId);

    // Book-Style Sections + Exact Firestore Rule Limits
    assert.ok(
      lesson.title.trim().length >= 5 && lesson.title.trim().length <= 240,
      `${lesson.lessonId}: title length invalid (${lesson.title.length})`
    );
    assert.ok(
      !lesson.title.includes('Part 3'),
      `${lesson.lessonId}: title must not contain prompt artifact markers`
    );
    assert.ok(
      (lesson.learningObjective || '').trim().length >= 15 &&
        (lesson.learningObjective || '').trim().length <= 600,
      `${lesson.lessonId}: learningObjective missing or > 600`
    );
    assert.ok(
      lesson.introduction.trim().length >= 20 && lesson.introduction.trim().length <= 2500,
      `${lesson.lessonId}: introduction length invalid (${lesson.introduction.length})`
    );
    assert.ok(
      lesson.whyImportant.trim().length >= 20 && lesson.whyImportant.trim().length <= 2500,
      `${lesson.lessonId}: whyImportant length invalid (${lesson.whyImportant.length})`
    );
    assert.ok(
      lesson.steps.length >= 3 && lesson.steps.length <= 25,
      `${lesson.lessonId}: steps count must be 3..25`
    );
    assert.ok(
      lesson.examples.length >= 1 && lesson.examples.length <= 10,
      `${lesson.lessonId}: examples count must be 1..10`
    );
    assert.ok(
      lesson.commonMistakes.length >= 1 && lesson.commonMistakes.length <= 12,
      `${lesson.lessonId}: commonMistakes count must be 1..12`
    );
    assert.ok(
      lesson.templates.length >= 1 && lesson.templates.length <= 10,
      `${lesson.lessonId}: templates count must be 1..10`
    );
    assert.ok(
      lesson.practicalTips.length >= 1 && lesson.practicalTips.length <= 25,
      `${lesson.lessonId}: practicalTips count must be 1..25`
    );
    assert.ok(
      lesson.summary.trim().length >= 20 && lesson.summary.trim().length <= 1500,
      `${lesson.lessonId}: summary length invalid (${lesson.summary.length})`
    );
    assert.ok(
      (lesson.actionChecklist || []).length >= 1 && (lesson.actionChecklist || []).length <= 20,
      `${lesson.lessonId}: actionChecklist count must be 1..20`
    );
    assert.ok(
      lesson.actionTask.trim().length >= 15 && lesson.actionTask.trim().length <= 1200,
      `${lesson.lessonId}: actionTask length invalid (${lesson.actionTask.length})`
    );
    assert.ok(
      (lesson.conversations || []).length <= 6,
      `${lesson.lessonId}: conversations count exceeds Firestore limit 6`
    );

    if (lesson.comparisonTable) {
      assert.ok(
        Array.isArray(lesson.comparisonTable.headers) &&
          lesson.comparisonTable.headers.length >= 2 &&
          lesson.comparisonTable.headers.length <= 6
      );
      assert.ok(
        Array.isArray(lesson.comparisonTable.rows) &&
          lesson.comparisonTable.rows.every((r) => Array.isArray(r.cells)),
        `${lesson.lessonId}: comparisonTable rows must use { cells: string[] } for Firestore compatibility`
      );
    }
  }

  // 3. Verify Customer Communication (Cat-08) has realistic Customer & Reseller conversations
  const commLessons = STARTER_SALES_GUIDE_LESSONS.filter(
    (l) => l.categoryId === 'customer-communication'
  );
  for (const commLesson of commLessons) {
    assert.ok(
      Array.isArray(commLesson.conversations) && commLesson.conversations.length >= 1,
      `${commLesson.lessonId}: Customer Communication lesson must include realistic Customer-Reseller conversations`
    );
    const turns = commLesson.conversations.flatMap((c) => c.turns);
    assert.ok(
      turns.some((t) => t.speaker === 'customer') && turns.some((t) => t.speaker === 'reseller'),
      `${commLesson.lessonId}: Customer Communication conversation must have both customer and reseller turns`
    );
  }

  // 4. Verify SalesGuideView.tsx book pagination & no boilerplate labels
  const viewContent = fs.readFileSync(
    path.join(process.cwd(), 'src/components/views/SalesGuideView.tsx'),
    'utf8'
  );
  assert.ok(viewContent.includes('আগের পৃষ্ঠা'), 'Must render আগের পৃষ্ঠা button');
  assert.ok(viewContent.includes('পরের পৃষ্ঠা'), 'Must render পরের পৃষ্ঠা button');
  assert.ok(viewContent.includes('কাস্টমার: '), 'Must render কাস্টমার: speaker label');
  assert.ok(viewContent.includes('রিসেলার: '), 'Must render রিসেলার: speaker label');
  assert.ok(!viewContent.includes('পাঠের উদ্দেশ্য:'), 'Must not render পাঠের উদ্দেশ্য boilerplate');
  const filesToScan = [
    'src/data/salesGuide/categories.ts',
    'src/data/salesGuide/cat01To03.ts',
    'src/data/salesGuide/cat04To06.ts',
    'src/data/salesGuide/cat07And09And10.ts',
    'src/data/salesGuide/cat08CustomerComm.ts',
    'src/data/salesGuideStarterContent.ts',
    'src/services/salesGuideService.ts',
    'src/components/views/SalesGuideView.tsx',
    'src/components/admin/SalesGuideManagementTab.tsx',
  ];
  const forbiddenVideoPatterns = [
    '<video',
    '<iframe',
    'youtube.com',
    'youtu.be',
    'vimeo.com',
    '.mp4',
    '.webm',
    'PlayCircle',
    'VideoIcon',
    'videoUrl',
    'videoEmbed',
    'videoThumbnail',
  ];

  for (const relPath of filesToScan) {
    const content = fs.readFileSync(path.join(process.cwd(), relPath), 'utf8');
    for (const pattern of forbiddenVideoPatterns) {
      assert.ok(
        !content.toLowerCase().includes(pattern.toLowerCase()),
        `Strict text-only violation in ${relPath}: found "${pattern}"`
      );
    }
  }

  // 5. Verify category merge/reordering, search filtering, bookmark filtering, traversal, draft/tombstone
  const mergedCatsDefault = mergeSalesGuideCategories([]);
  assert.equal(mergedCatsDefault.length, 10);
  assert.equal(mergedCatsDefault[0].id, 'organic-marketing');
  assert.equal(mergedCatsDefault[0].orderNumber, '01');

  const customCats = mergeSalesGuideCategories([
    {
      id: 'customer-communication',
      sortOrder: 1,
      taglineBn: 'আপডেটেড কাস্টমার কমিউনিকেশন বিবরণ',
    },
    {
      id: 'organic-marketing',
      sortOrder: 8,
    },
  ]);
  assert.equal(customCats[0].id, 'customer-communication');
  assert.equal(customCats[0].orderNumber, '01');
  assert.equal(customCats[0].taglineBn, 'আপডেটেড কাস্টমার কমিউনিকেশন বিবরণ');

  const lessonsWithCustomOrder = mergeSalesGuideLessons([], false, [], customCats);
  assert.equal(lessonsWithCustomOrder[0].categoryId, 'customer-communication');

  const searchResults = filterSalesGuideLessons(STARTER_SALES_GUIDE_LESSONS, {
    searchQuery: 'ROAS',
  });
  assert.ok(searchResults.length >= 1, 'Search for ROAS should match Paid Marketing lesson');

  const dialogueSearch = filterSalesGuideLessons(STARTER_SALES_GUIDE_LESSONS, {
    searchQuery: 'আসসালামু আলাইকুম',
  });
  assert.ok(dialogueSearch.length >= 5, 'Search should match template & conversation scripts');

  const savedResults = filterSalesGuideLessons(STARTER_SALES_GUIDE_LESSONS, {
    savedOnly: true,
    savedLessonIds: [STARTER_SALES_GUIDE_LESSONS[0].lessonId],
  });
  assert.equal(savedResults.length, 1);

  const ordered = mergeSalesGuideLessons([], false, []);
  assert.equal(ordered.length, 115);
  const adjFirst = getAdjacentLessons(ordered, ordered[0].lessonId);
  assert.equal(adjFirst.previousLesson, null);
  assert.equal(adjFirst.nextLesson?.lessonId, ordered[1].lessonId);

  const adjLast = getAdjacentLessons(ordered, ordered[ordered.length - 1].lessonId);
  assert.equal(adjLast.nextLesson, null);
  assert.equal(adjLast.previousLesson?.lessonId, ordered[ordered.length - 2].lessonId);

  const unpublishedOverride = {
    ...ordered[0],
    publicationStatus: 'draft' as const,
  };
  const userVisible = mergeSalesGuideLessons([unpublishedOverride], false, []);
  assert.equal(userVisible.some((l) => l.lessonId === ordered[0].lessonId), false);
  const adminVisible = mergeSalesGuideLessons([unpublishedOverride], true, []);
  assert.equal(adminVisible.some((l) => l.lessonId === ordered[0].lessonId), true);

  const afterDelete = mergeSalesGuideLessons([], true, [ordered[0].lessonId]);
  assert.equal(afterDelete.some((l) => l.lessonId === ordered[0].lessonId), false);

  // 6. Verify Firestore rules & blueprint coverage
  const rulesText = fs.readFileSync(path.join(process.cwd(), 'firestore.rules'), 'utf8');
  assert.ok(rulesText.includes('match /salesGuideLessons/{lessonId}'));
  assert.ok(rulesText.includes('match /salesGuideCategories/{categoryId}'));
  assert.ok(rulesText.includes('match /salesGuideProgress/{progressDocId}'));
  assert.ok(rulesText.includes('isValidSalesGuideLesson(data)'));
  assert.ok(rulesText.includes('isValidSalesGuideCategory(data)'));

  const blueprintText = fs.readFileSync(path.join(process.cwd(), 'firebase-blueprint.json'), 'utf8');
  assert.ok(blueprintText.includes('"SalesGuideLesson"'));
  assert.ok(blueprintText.includes('"SalesGuideCategory"'));
  assert.ok(blueprintText.includes('"/salesGuideLessons/{lessonId}"'));
  assert.ok(blueprintText.includes('"/salesGuideCategories/{categoryId}"'));
  assert.ok(blueprintText.includes('"/users/{userId}/salesGuideProgress/{progressDocId}"'));

  console.log(
    `[OK] Sales Guide verification passed: 10 categories, ${STARTER_SALES_GUIDE_LESSONS.length} text-only Bangla lessons (25 in Cat-08), Part 3B/3C metadata, 0 video artifacts, Firestore rules & category CMS verified.`
  );
}

runSalesGuideVerification();
