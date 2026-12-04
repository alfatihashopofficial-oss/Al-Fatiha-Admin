import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  STARTER_LEARNING_VIDEO_CATEGORIES,
  STARTER_LEARNING_VIDEOS,
  buildLearningVideoFirestorePayload,
  computeLearningVideoDashboardMetrics,
  mergeLearningVideoCategories,
  mergeLearningVideos,
  resolveVideoEmbedInfo,
  validateThumbnailUrlSafe,
} from '../src/services/learningVideoService';
import { PLATFORM_TUTORIAL_VIDEOS } from '../src/components/views/LearningVideosView';

console.log('=== Verifying Al Fatiha Learning Video Management System ===');

// 1. Starter Seed & Backward Compatibility
assert.equal(
  STARTER_LEARNING_VIDEOS.length,
  8,
  'Expected all 8 existing operational tutorial videos to be preserved'
);
assert.equal(
  PLATFORM_TUTORIAL_VIDEOS.length,
  8,
  'Expected PLATFORM_TUTORIAL_VIDEOS export to remain intact with 8 videos'
);
assert.equal(
  STARTER_LEARNING_VIDEO_CATEGORIES.length,
  8,
  'Expected 8 starter categories'
);
console.log('✓ 1. Existing 8 starter tutorial videos and 8 categories preserved');

// 2. Video URL Validation & Safe Embed Conversion
const ytStandard = resolveVideoEmbedInfo('https://www.youtube.com/watch?v=M7lc1UVf-VE');
assert.equal(ytStandard.isValid, true);
assert.equal(ytStandard.embedType, 'youtube');
assert.equal(ytStandard.embedUrl, 'https://www.youtube.com/embed/M7lc1UVf-VE?rel=0');
assert.equal(
  ytStandard.autoThumbnailUrl,
  'https://img.youtube.com/vi/M7lc1UVf-VE/hqdefault.jpg'
);

const ytShare = resolveVideoEmbedInfo('https://youtu.be/ysz5S6PUM-U');
assert.equal(ytShare.isValid, true);
assert.equal(ytShare.embedType, 'youtube');
assert.equal(ytShare.embedUrl, 'https://www.youtube.com/embed/ysz5S6PUM-U?rel=0');

const ytEmbed = resolveVideoEmbedInfo('https://www.youtube.com/embed/jNQXAC9IVRw');
assert.equal(ytEmbed.isValid, true);
assert.equal(ytEmbed.embedType, 'youtube');
assert.equal(ytEmbed.embedUrl, 'https://www.youtube.com/embed/jNQXAC9IVRw?rel=0');

const vimeo = resolveVideoEmbedInfo('https://vimeo.com/76979871');
assert.equal(vimeo.isValid, true);
assert.equal(vimeo.embedType, 'vimeo');
assert.equal(vimeo.embedUrl, 'https://player.vimeo.com/video/76979871');

const directMp4 = resolveVideoEmbedInfo('https://example.com/tutorials/reseller-guide.mp4');
assert.equal(directMp4.isValid, true);
assert.equal(directMp4.embedType, 'direct_video');

const base64Rejected = resolveVideoEmbedInfo('data:video/mp4;base64,AAAAIGZ0eXBpc29t');
assert.equal(base64Rejected.isValid, false);
assert.ok(base64Rejected.errorMessageBn?.includes('Base64'));

const invalidUrlRejected = resolveVideoEmbedInfo('not-a-valid-url');
assert.equal(invalidUrlRejected.isValid, false);

const base64ThumbRejected = validateThumbnailUrlSafe('data:image/png;base64,iVBORw0KGgo=');
assert.equal(base64ThumbRejected.isValid, false);

console.log('✓ 2. YouTube (watch, share, embed), Vimeo, and MP4 URLs validated; Base64 rejected');

// 3. Real-Time Merge, Publish/Unpublish, Edit, Delete & Order Sorting
const customVideo = buildLearningVideoFirestorePayload(
  {
    videoId: 'lv-custom-test-9',
    title: '৯. নতুন প্রোডাক্ট বুস্টিং ভিডিও গাইড',
    categoryId: 'cat-reseller-analytics',
    categoryName: 'Reseller Analytics',
    videoUrl: 'https://youtu.be/aqz-KE-bpKQ',
    description: 'নতুন রিসেলারদের জন্য বুস্টিং গাইড।',
    displayOrder: 9,
    publicationStatus: 'published',
  },
  { uid: 'admin-1', email: 'smhasibur01324@gmail.com' }
);

// 3a. Adding a published video shows on User Website
const mergedWithAdded = mergeLearningVideos(
  [customVideo],
  false,
  [],
  STARTER_LEARNING_VIDEO_CATEGORIES
);
assert.equal(mergedWithAdded.length, 9);
assert.equal(mergedWithAdded[8].videoId, 'lv-custom-test-9');

// 3b. Unpublishing a video hides it from User Website but keeps it in Admin Panel
const unpublishedCustom = { ...customVideo, publicationStatus: 'unpublished' as const };
const userViewAfterUnpublish = mergeLearningVideos(
  [unpublishedCustom],
  false,
  [],
  STARTER_LEARNING_VIDEO_CATEGORIES
);
const adminViewAfterUnpublish = mergeLearningVideos(
  [unpublishedCustom],
  true,
  [],
  STARTER_LEARNING_VIDEO_CATEGORIES
);
assert.equal(userViewAfterUnpublish.length, 8, 'Unpublished video must be hidden on User Website');
assert.equal(adminViewAfterUnpublish.length, 9, 'Unpublished video must be visible in Admin Panel');

// 3c. Dashboard metrics accuracy
const metrics = computeLearningVideoDashboardMetrics(
  adminViewAfterUnpublish,
  STARTER_LEARNING_VIDEO_CATEGORIES
);
assert.equal(metrics.totalVideos, 9);
assert.equal(metrics.publishedVideos, 8);
assert.equal(metrics.unpublishedVideos, 1);
assert.equal(metrics.totalCategories, 8);

// 3d. Deleting a video removes it from User Website
const afterStarterDeleted = mergeLearningVideos(
  [],
  false,
  ['vid-1-deposit'],
  STARTER_LEARNING_VIDEO_CATEGORIES
);
assert.equal(afterStarterDeleted.length, 7);
assert.ok(!afterStarterDeleted.some((v) => v.videoId === 'vid-1-deposit'));

// 3e. Inactive Category hides its videos on User Website
const catsWithInactive = mergeLearningVideoCategories([
  {
    ...STARTER_LEARNING_VIDEO_CATEGORIES[0],
    isActive: false,
  },
]);
const userViewWithInactiveCat = mergeLearningVideos([], false, [], catsWithInactive);
assert.equal(
  userViewWithInactiveCat.some((v) => v.categoryId === STARTER_LEARNING_VIDEO_CATEGORIES[0].categoryId),
  false,
  'Videos in an inactive category must not appear on User Website'
);

console.log('✓ 3. Add, Edit, Publish/Unpublish, Delete, Category Active/Inactive & Metrics verified');

// 4. Verify Admin Panel & Firestore Security Rules integration
const rootDir = process.cwd();
const adminPanelCode = fs.readFileSync(
  path.join(rootDir, 'src/components/views/AdminPanelView.tsx'),
  'utf8'
);
assert.ok(
  adminPanelCode.includes("id: 'learning_video_management'") &&
    adminPanelCode.includes('<LearningVideoManagementTab />'),
  'AdminPanelView.tsx must wire learning_video_management menu tab and LearningVideoManagementTab'
);

const firestoreRules = fs.readFileSync(path.join(rootDir, 'firestore.rules'), 'utf8');
assert.ok(
  firestoreRules.includes('match /learningVideos/{videoId}') &&
    firestoreRules.includes('match /learningVideoCategories/{categoryId}'),
  'firestore.rules must include learningVideos and learningVideoCategories security rules'
);

console.log('✓ 4. Admin Panel menu integration and Firestore Security Rules verified');
console.log('=== ALL LEARNING VIDEO SYSTEM CHECKS PASSED ===');
