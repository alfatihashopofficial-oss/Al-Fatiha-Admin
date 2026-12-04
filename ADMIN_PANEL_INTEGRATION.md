# E-commerce Website Management Project — Separate Admin Panel Integration Guide

এই ডকুমেন্টটি **User Website** এবং **পৃথক Google AI Studio Admin Panel Project**-এর মধ্যে সমন্বিত Firebase ও Database ইন্টিগ্রেশন চুক্তি (Integration Contract) নির্ধারণ করে।

---

## ১. শেয়ার্ড Firebase Configuration (Shared Backend Target)

পৃথক Admin Panel প্রজেক্টে ঠিক একই অনুমোদিত Firebase Project ও Firestore Database ব্যবহার করতে হবে:

- **Firebase Project ID:** `imagined-garden-1ggh3`
- **Firestore Database ID:** `ai-studio-alfatihaonlinesh-fcb95f29-2c48-4842-a8e4-1b0824c5ef5f`
- **Firebase Storage Bucket:** `imagined-garden-1ggh3.firebasestorage.app`
- **Firestore SDK Initialization:** `initializeFirestore(app, { experimentalAutoDetectLongPolling: true }, 'ai-studio-alfatihaonlinesh-fcb95f29-2c48-4842-a8e4-1b0824c5ef5f')`

> **নিরাপত্তা নোট:** Admin Panel-এ অ্যাডমিন অনুমতি কেবল Firebase Authentication + Verified Email / `/admins/{uid}` (`isAdmin()`) এর মাধ্যমে নিয়ন্ত্রিত। কোনো Client-side ফ্ল্যাগ বা localStorage দিয়ে Admin অধিকার দেওয়া যাবে না।

---

## ২. Collection ১: `websitePackages` (`/websitePackages/{packageId}`)

Admin Panel এখান থেকে নতুন E-commerce Website Package তৈরি, এডিট, মূল্য নির্ধারণ, পাবলিশ/আনপাবলিশ (`publicationStatus`), সক্রিয়/নিষ্ক্রিয় (`isEnabled`) এবং ডিলিট করবে।

User Website কেবল `publicationStatus == 'published'` এবং `isEnabled == true` থাকা প্যাকেজগুলোই রিয়েল-টাইমে লোড করে দেখাবে।

### Required & Allowed Fields Schema

```json
{
  "packageId": "pkg-starter-store-01",
  "name": "স্টার্টার ই-কমার্স ওয়েবসাইট",
  "slug": "starter-ecommerce-website",
  "category": "ফ্যাশন ও লাইফস্টাইল",
  "shortDescription": "নতুন অনলাইন শপের জন্য দ্রুতগতির মোবাইল-রেসপন্সিভ ই-কমার্স ওয়েবসাইট।",
  "description": "সম্পূর্ণ বাংলা ও ইংরেজি সাপোর্টসহ কাস্টম স্টোরফ্রন্ট, প্রোডাক্ট ম্যানেজমেন্ট ও অর্ডার ট্র্যাকিং...",
  "features": [
    "মোবাইল-ফার্স্ট রেসপন্সিভ ডিজাইন",
    "প্রোডাক্ট ও ক্যাটাগরি ম্যানেজমেন্ট",
    "SEO ফ্রেন্ডলি স্ট্রাকচার"
  ],
  "priceBdt": 12500,
  "thumbnailImage": "https://firebasestorage.googleapis.com/...",
  "previewImages": [
    "https://firebasestorage.googleapis.com/..."
  ],
  "demoUrl": "https://demo.example.com",
  "deliveryEstimateText": "৫-৭ কর্মদিবস",
  "publicationStatus": "published",
  "isEnabled": true,
  "sortOrder": 1,
  "updatedByUid": "admin_firebase_uid",
  "updatedByEmail": "admin@example.com",
  "createdAt": "2026-11-18T06:00:00.000Z",
  "updatedAt": "2026-11-18T06:00:00.000Z"
}
```

### Field Rules (Admin Panel যা মানতে হবে)
- `packageId`: ডকুমেন্ট আইডির সমান হতে হবে (`^[a-zA-Z0-9_-]{2,128}$`)
- `priceBdt`: ধনাত্মক সংখ্যা (`> 0` এবং `<= 50000000`)
- `publicationStatus`: `'published' | 'draft' | 'archived'`
- `isEnabled`: `true | false` (বন্ধ করলে User Website-এ দেখাবে না এবং নতুন অর্ডার গ্রহণ করবে না)
- `thumbnailImage`: প্যাকেজ কার্ডের প্রধান ছবি; `previewImages`: বিস্তারিত পেজের গ্যালারি ছবি (সর্বোচ্চ ১০টি)

---

## ৩. Collection ২: `websiteOrders` (`/websiteOrders/{orderId}`)

User Website থেকে গ্রাহক যখন অর্ডার কনফার্ম করে, তখন Server API (`POST /api/website-orders/create`) স্বয়ংক্রিয়ভাবে ডাটাবেস থেকে প্যাকেজের বর্তমান `priceBdt` যাচাই করে নিচের স্ট্রাকচারে অর্ডার তৈরি করে।

```json
{
  "orderId": "WEB-20261118-A1B2C3",
  "ownerUid": "user_firebase_uid",
  "ownerEmail": "customer@example.com",
  "customerName": "মো. তানভীর হাসান",
  "mobileNumber": "01711223344",
  "email": "tanvir@example.com",
  "businessName": "স্বপ্নকুটিরের অনলাইন শপ",
  "businessType": "ফ্যাশন ও ক্লোথিং",
  "packageId": "pkg-starter-store-01",
  "packageNameSnapshot": "স্টার্টার ই-কমার্স ওয়েবসাইট",
  "packagePriceBdt": 12500,
  "notes": "নীল রঙের থিম পছন্দ",
  "status": "Pending",
  "idempotencyKey": "usr123_pkg456_abc...",
  "adminNote": "অ্যাডমিনের আপডেট নোট (ঐচ্ছিক)",
  "assignedDeveloperNote": "ডেভেলপার নোট (ঐচ্ছিক)",
  "createdAt": "2026-11-18T06:15:00.000Z",
  "updatedAt": "2026-11-18T06:15:00.000Z"
}
```

### Order Status Lifecycle (Admin Panel-এর অনুমোদিত স্ট্যাটাসসমূহ)
Admin Panel অর্ডারের `status` ফিল্ড কেবল নিচের ৫টি মানের মধ্যে আপডেট করতে পারবে:
1. `Pending` (নতুন অর্ডার তৈরির সময় স্বয়ংক্রিয়ভাবে সেট হয়)
2. `Confirmed`
3. `In Progress`
4. `Completed`
5. `Cancelled`

### Admin Update Rules (`firestore.rules` কর্তৃক সুরক্ষিত)
- `update` অপারেশনের সময় `orderId`, `ownerUid`, `packageId`, `packagePriceBdt`, `idempotencyKey`, এবং `createdAt` পরিবর্তন করা যাবে না।
- ইউজার কখনোই নিজের বা অন্যের অর্ডারের `status` বা `packagePriceBdt` পরিবর্তন করতে পারবে না।
- `adminNote` আপডেট করলে তা User Website-এর **"আমার অর্ডার"** পেজে গ্রাহক রিয়েল-টাইমে দেখতে পাবে।

---

## ৪. Collection ৩: `websiteOrderIdempotency` (`/websiteOrderIdempotency/{idemId}`)

ডাবল-ক্লিক বা নেটওয়ার্ক রি-ট্রাইতে ডুপ্লিকেট অর্ডার তৈরি হওয়া ঠেকাতে ব্যবহৃত লক কালেকশন (`WEBIDEM-{idempotencyKey}`):
- ইউজার অর্ডার তৈরি করার সময় `websiteOrders/{orderId}`-এর সাথে অ্যাটমিকভাবে তৈরি হয়।
- আপডেট ও ডিলিট সম্পূর্ণ নিষিদ্ধ (`allow update, delete: if false;`)।

---

## ৫. প্রয়োজনীয় Composite Indexes (`firestore.indexes.json`)

- `websitePackages`: `publicationStatus ASC`, `isEnabled ASC`, `sortOrder ASC`
- `websiteOrders`: `ownerUid ASC`, `createdAt DESC`
- `websiteOrders`: `status ASC`, `createdAt DESC`
