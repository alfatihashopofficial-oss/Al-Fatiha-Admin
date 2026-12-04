# Al Fatiha Dropshipping Platform — Phase 1 Production Environment Preparation & Deployment Runbook

**Last Audited:** 2026-11-17  
**Target Firebase Project ID:** `imagined-garden-1ggh3`  
**Target Firestore Database ID:** `ai-studio-alfatihaonlinesh-fcb95f29-2c48-4842-a8e4-1b0824c5ef5f`  
**Current Overall Production Readiness:** `NOT READY`

> **গুরুত্বপূর্ণ:** এই ডকুমেন্টটি শুধুমাত্র প্রস্তুতিমূলক নির্দেশিকা ও রিড-অনলি অডিট রিপোর্ট। কোনো Phase 1 হার্ডেনিং কোড, লাইভ ডেটাবেস, IAM রোল বা ডিপ্লয়মেন্ট পরিবর্তন করা হয়নি।

---

## A. Production Cloud Run Service Account & IAM Preparation

### 1. Preview বনাম Production Service Account পৃথকীকরণ
- **AI Studio Preview Service Account:** `ais-sandbox@ais-asia-southeast1-d681eb7837.iam.gserviceaccount.com` (হোস্ট প্রজেক্ট `ais-asia-southeast1-d681eb7837`-এর শেয়ার্ড স্যান্ডবক্স অ্যাকাউন্ট; বর্তমানে `PERMISSION_DENIED`)।
- **Production Cloud Run Service Account:** প্রোডাকশনে আপনার নিজের GCP প্রজেক্টে চালিত Cloud Run সার্ভিসের ডেডিকেটেড Runtime Service Account ব্যবহার করতে হবে। **শেয়ার্ড স্যান্ডবক্স অ্যাকাউন্টে প্রোডাকশন IAM অনুমতি দেওয়া উচিত নয়।**

### 2. Production Cloud Run Service Account শনাক্ত করার পদ্ধতি

#### পদ্ধতি ১ — Google Cloud Console
1. Google Cloud Console -> **Cloud Run** -> আপনার Production Service নির্বাচন করুন।
2. উপরের **Security** (বা **Revisions** -> নির্বাচিত Revision-এর Details) ট্যাবে যান।
3. **Service account** ফিল্ডে ইমেইলটি দেখুন (যেমন: `<name>@<production-project>.iam.gserviceaccount.com` অথবা `<project-number>-compute@developer.gserviceaccount.com`)।

#### পদ্ধতি ২ — `gcloud` CLI
```bash
# সার্ভিসের বর্তমান Runtime Service Account দেখা
gcloud run services describe <CLOUD_RUN_SERVICE_NAME> \
  --region=<REGION> \
  --project=<CLOUD_RUN_PROJECT_ID> \
  --format="value(spec.template.spec.serviceAccountName)"

# নির্দিষ্ট রিজিয়নে সব Cloud Run সার্ভিস ও তাদের Service Account তালিকা দেখা
gcloud run services list \
  --region=<REGION> \
  --project=<CLOUD_RUN_PROJECT_ID> \
  --format="table(metadata.name,spec.template.spec.serviceAccountName,status.url)"
```

#### পদ্ধতি ৩ — Live Runtime Container Metadata Server (সার্ভারের ভেতর থেকে Read-Only)
```bash
curl -sS -H "Metadata-Flavor: Google" \
  http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/email
```

### 3. Production Service Account-এর জন্য ন্যূনতম IAM Role ও Permissions (Least-Privilege)
টার্গেট Firebase প্রজেক্ট **`imagined-garden-1ggh3`**-এ শুধুমাত্র নিচের ন্যূনতম IAM রোলটি প্রয়োজন (`roles/owner` বা `roles/editor` দেবেন না):

- **প্রয়োজনীয় ন্যূনতম IAM Role:** `roles/datastore.user` (**Cloud Datastore User**)
- **সংশ্লিষ্ট মূল Permissions (`roles/datastore.user`):**
  - `datastore.databases.get`
  - `datastore.entities.get`
  - `datastore.entities.list`
  - `datastore.entities.create`
  - `datastore.entities.update`
  - `datastore.entities.delete`
  - `datastore.indexes.get`
  - `datastore.indexes.list`

*(দ্রষ্টব্য: আপনার নিজের `gcloud` অ্যাডমিন সেশন থেকে যাচাই ও অনুমোদনের পর নিচের নীতিতে বাইন্ডিং চেক/প্রদান করবেন)*:
```bash
# বিদ্যমান IAM পলিসিতে সার্ভিস অ্যাকাউন্টের রোল যাচাই (Read-Only)
gcloud projects get-iam-policy imagined-garden-1ggh3 \
  --flatten="bindings[].members" \
  --filter="bindings.members:serviceAccount:<PRODUCTION_CLOUD_RUN_SA_EMAIL>" \
  --format="table(bindings.role)"

# প্রয়োজনীয় ন্যূনতম রোল প্রদান (শুধুমাত্র অনুমোদিত অপারেটর দ্বারা প্রোডাকশন প্রস্তুতির সময়)
gcloud projects add-iam-policy-binding imagined-garden-1ggh3 \
  --member="serviceAccount:<PRODUCTION_CLOUD_RUN_SA_EMAIL>" \
  --role="roles/datastore.user"
```

### 4. Application Default Credentials (ADC) প্রস্তুতি যাচাই
- `server.ts`-এর `buildAdminAppOptions()`-এ `FIREBASE_SERVICE_ACCOUNT_JSON` না থাকলে স্বয়ংক্রিয়ভাবে `{ projectId: "imagined-garden-1ggh3" }` দিয়ে Firebase Admin SDK ইনিশিয়ালাইজ হয়, যা Cloud Run Metadata Server থেকে **ADC (Application Default Credentials)** গ্রহণ করে।
- `Dockerfile` কোনো প্রাইভেট কী বা `.env` ফাইল কপি করে না; কন্টেইনারে Cloud Run স্বয়ংক্রিয়ভাবে `cloud-platform` OAuth স্কোপসহ শর্ট-লিভড ADC টোকেন সরবরাহ করে।
- **`FIREBASE_SERVICE_ACCOUNT_JSON` ব্যবহারের প্রয়োজন নেই** যখন Production Cloud Run Service Account-এ সরাসরি `imagined-garden-1ggh3`-এর `roles/datastore.user` রোল যুক্ত থাকে।

---

## B. Firestore Rules Emulator Setup & Commands

### 1. বর্তমান পরিবেশের অবস্থা
- `which java` / `java -version`: **Java / OpenJDK অনুপস্থিত (`java: command not found`)**
- Firebase CLI: ইনস্টল করা আছে (`15.34.1`)
- Emulator Execution Status in Current Container: **`BLOCKED`**

### 2. Java-সমৃদ্ধ Local বা CI পরিবেশের Setup নির্দেশনা

#### Ubuntu / Debian / GitHub Actions (`ubuntu-latest`)
```bash
sudo apt-get update && sudo apt-get install -y openjdk-21-jre-headless
java -version
npm ci
```

#### macOS (Homebrew)
```bash
brew install openjdk@21
sudo ln -sfn "$(brew --prefix)/opt/openjdk@21/libexec/openjdk.jdk" /Library/Java/JavaVirtualMachines/openjdk-21.jdk
java -version
npm ci
```

#### Windows (Winget / Chocolatey)
```powershell
winget install EclipseAdoptium.Temurin.21.JDK
java -version
npm ci
```

#### GitHub Actions উদাহরণ (`actions/setup-java@v4`)
```yaml
- uses: actions/setup-java@v4
  with:
    distribution: temurin
    java-version: '21'
- run: npm ci
- run: npm run test:rules
```

### 3. তিনটি Rules Test Suite-এর পৃথক কমান্ড ও Expected Result

| Suite | পৃথক কমান্ড | Expected Result (সফল হলে) | বর্তমান অবস্থা (এই পরিবেশে) |
| :--- | :--- | :--- | :--- |
| **1. Product Rules Emulator Suite** | `npx firebase emulators:exec --only firestore,auth --project demo-alfatiha-rules-audit "npx tsx scripts/test-product-rules-emulator.ts"` | `SUMMARY: <N>/<N> Product Security Rules Emulator Assertions PASSED across all 13 required cases.` এবং exit code `0` | **`BLOCKED`** (Java নেই) |
| **2. Firestore Core & Referral Rules Emulator Suite** | `npx firebase emulators:exec --only firestore,auth --project demo-alfatiha-emulator-audit "npx tsx scripts/test-firestore-rules-emulator.ts"` | `SUMMARY: <N>/<N> Authenticated Firestore Emulator Rules Tests PASSED.` এবং exit code `0` | **`BLOCKED`** (Java নেই) |
| **3. Platform-Wide Multi-Role Security Rules Suite** | `npx firebase emulators:exec --only firestore,auth --project demo-alfatiha-rules-audit "npx tsx scripts/test-platform-security-rules-emulator.ts"` | `SUMMARY: <N>/<N> Platform Security Rules Emulator Tests PASSED.` এবং exit code `0` | **`BLOCKED`** (Java নেই) |
| **Combined Suite** | `npm run test:rules` | তিনটি স্যুইটই ক্রমান্বয়ে PASS হয়ে exit code `0` রিটার্ন করবে | **`BLOCKED`** (Java নেই) |

> **সতর্কতা:** কোনো Rules Test বাস্তবে পাস না হওয়া পর্যন্ত `firestore.rules` ডিপ্লয় করা যাবে না।

---

## C. Pre-Deployment Checklist

- [ ] **Cloud Run Service Account verified** (`gcloud run services describe` বা Console-এ ডেডিকেটেড প্রোডাকশন SA নিশ্চিত করা হয়েছে)
- [ ] **Firestore IAM verified** (`imagined-garden-1ggh3` প্রজেক্টে উক্ত প্রোডাকশন SA-তে `roles/datastore.user` যুক্ত রয়েছে)
- [ ] **`adminFirestoreReady: true`** (প্রোডাকশন/স্টেজিং `GET /api/health`-এ `adminFirestoreReady: true`, `adminFirestoreReason: "VERIFIED_ADMIN_SDK"` পাওয়া গেছে)
- [ ] **Firestore Rules Emulator: 100% passed** (Java-সমৃদ্ধ পরিবেশে `npm run test:rules`-এর তিনটি স্যুইটই পাস করেছে)
- [x] **Composite Index configuration validated** (`firebase.json` ও `firestore.indexes.json`-এ ৮টি কম্পোজিট ইনডেক্সের JSON ও স্কিমা ভ্যালিডেশন পাস করেছে; *এখনও Firebase-এ ডিপ্লয় করা হয়নি*)
- [ ] **Staging End-to-End Deposit Test passed** (স্টেজিংয়ে Manual Deposit Submit -> Admin Verify -> Wallet & Ledger অ্যাটমিক আপডেট যাচাই)
- [ ] **ZiniPay webhook settlement verified** (স্টেজিংয়ে ZiniPay Webhook ইনভয়েস ভেরিফিকেশন ও একবার-মাত্র সেটেলমেন্ট যাচাই)

---

## D. Audit & Verification Matrix

| ধাপ / পরীক্ষা | ফলাফল | বিস্তারিত |
| :--- | :--- | :--- |
| Cloud Run Runtime SA Identification (Metadata Probe) | **PASSED** | `ais-sandbox@ais-asia-southeast1-d681eb7837.iam.gserviceaccount.com` শনাক্ত (হোস্ট: `ais-asia-southeast1-d681eb7837`, সার্ভিস: `ais-dev-zf2l7oudgsmqn3prhtckew`) |
| `firebase.json` & `firestore.indexes.json` Local Validation | **PASSED** | `firebase.json valid: true`, `8`টি Composite Index সঠিকভাবে সংজ্ঞায়িত |
| Static Rules Security Lint (`npx eslint firestore.rules`) | **PASSED** | Exit code `0`, কোনো সিনট্যাক্স বা সিকিউরিটি-রুল ত্রুটি নেই |
| Phase 1 Deposit & Wallet Security Suite (`npx tsx scripts/test-phase1-deposit-wallet-security.ts`) | **PASSED** | `19/19` টেস্ট পাস (লোকাল মক সার্ভারে, লাইভ DB-তে কোনো Read/Write ছাড়া) |
| Platform Stability Verification (`npm run verify:stability`) | **PASSED** | `23/23` স্ট্যাটিক ও রিগ্রেশন চেক পাস |
| OpenJDK / Java Runtime Check (`which java` / `java -version`) | **FAILED** | `java: command not found` |
| Firestore Rules Emulator (`npm run test:rules` — ৩টি স্যুইট) | **BLOCKED** | Java অনুপস্থিত থাকায় ইমুলেটর চালু করা সম্ভব নয় |
| Production Cloud Run IAM Binding Check (`imagined-garden-1ggh3`) | **NOT RUN** | `gcloud` অনুপস্থিত ও পরিবর্তন নিষিদ্ধ থাকায় প্রোডাকশন Cloud Run SA-এর লাইভ IAM বাইন্ডিং যাচাই হয়নি |
| Live Database Read/Write Test | **NOT RUN** | কঠোর নির্দেশনা অনুযায়ী লাইভ ডেটাবেসে কোনো Read/Write টেস্ট চালানো হয়নি |
| Staging End-to-End Deposit & ZiniPay Webhook Live Test | **NOT RUN** | প্রোডাকশন IAM ও Rules ডিপ্লয়মেন্টের পর স্টেজিংয়ে সম্পাদনের জন্য পেন্ডিং |
