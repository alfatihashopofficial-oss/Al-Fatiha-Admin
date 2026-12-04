/**
 * Sample Demo Review Dataset (100 Sample Reviews)
 * Strictly for development and preview purposes.
 *
 * Requirements:
 * - 97 Positive Sample Reviews (4 to 5 Stars)
 * - 3 Negative/Constructive Sample Reviews (1 to 3 Stars)
 * - Natural, varied Bangla texts covering product quality, delivery, customer support, packaging, shopping experience.
 * - Explicitly labeled as "ডেমো রিভিউ – প্রকৃত ক্রেতার রিভিউ নয়".
 * - Kept strictly separate from real customer reviews; does not affect live average ratings.
 */

export interface SampleDemoReview {
  id: string;
  rating: number;
  isPositive: boolean;
  category: 'product_quality' | 'delivery' | 'support' | 'packaging' | 'shopping_experience';
  commentBn: string;
  reviewerLabelBn: string;
  dateStr: string;
  isDemoReview: true;
}

const positiveReviewComments: {
  comment: string;
  category: SampleDemoReview['category'];
  rating: number;
}[] = [
  // Product Quality (25)
  { comment: 'পণ্যের কাপড় ও সেলাইয়ের কোয়ালিটি খুবই চমৎকার। ছবির সাথে বাস্তবের হুবহু মিল পেয়েছি।', category: 'product_quality', rating: 5 },
  { comment: 'ফেব্রিক্স অত্যন্ত আরামদায়ক এবং সফট। কালার এক ওয়াশেও নষ্ট হয়নি, প্রিমিয়াম ফিনিশিং।', category: 'product_quality', rating: 5 },
  { comment: 'অসাধারণ কোয়ালিটি! এই বাজেটে এমন ভালো মানের প্রডাক্ট পাবো আশা করিনি।', category: 'product_quality', rating: 5 },
  { comment: 'কাপড়টা যেমন চেয়েছিলাম ঠিক তেমনই পেয়েছি। সাইজও একদম পারফেক্ট হয়েছে।', category: 'product_quality', rating: 5 },
  { comment: 'ম্যাটেরিয়াল যথেষ্ট টেকসই মনে হচ্ছে। ফিটিংস এবং কালার কম্বিনেশন চমৎকার।', category: 'product_quality', rating: 5 },
  { comment: 'আল ফাতিহা ড্রপশিপিং প্ল্যাটফর্মের প্রোডাক্ট সবসময়ই আস্থার মতো। কোয়ালিটি নিয়ে কোনো সন্দেহ নেই।', category: 'product_quality', rating: 5 },
  { comment: 'শার্টের স্টিচিং আর বোতামের কোয়ালিটি অনেক ভালো। ডেলিভারি পাওয়ার পর খুব খুশি হয়েছি।', category: 'product_quality', rating: 5 },
  { comment: 'কালারটা বাস্তবে দেখতে আরও অনেক বেশি আকর্ষণীয়। ১০০% অরিজিনাল ফিনিশিং।', category: 'product_quality', rating: 5 },
  { comment: 'প্রোডাক্টের ফিনিশিং নিখুঁত। কাস্টমারকে দিয়ে প্রশংসা পেয়েছি।', category: 'product_quality', rating: 5 },
  { comment: 'টি-শার্টের জিএসএম বেশ ভালো, গরমে পরার জন্য একদম আরামদায়ক।', category: 'product_quality', rating: 5 },
  { comment: 'ওয়াচটির মেটাল বডি এবং চেইন অনেক মজবুত। প্রিমিয়াম লুক দেয়।', category: 'product_quality', rating: 5 },
  { comment: 'জুতার সোল ও চামড়ার কোয়ালিটি বেশ ভালো। পায়ে দিয়ে আরাম পাওয়া যায়।', category: 'product_quality', rating: 4 },
  { comment: 'প্যান্টের স্টিচিং ও পকেটের ফিনিশিং খুব সুন্দর। সাইজ চার্ট একদম অ্যাকুরেট ছিল।', category: 'product_quality', rating: 5 },
  { comment: 'ডিসপ্লেতে যেমন দেখেছি বাস্তবে একই পণ্য পেয়েছি। কোনো ত্রুটি ছিল না।', category: 'product_quality', rating: 5 },
  { comment: 'প্রোডাক্ট হাতে পাওয়ার পর পরিবারের সবাই খুব পছন্দ করেছে। কোয়ালিটি এ-ওয়ান।', category: 'product_quality', rating: 5 },
  { comment: 'অল্প দামে এতো ভালো প্রিমিয়াম জিনিস সত্যি প্রশংসনীয়। পরবর্তীতে আবারও অর্ডার করবো।', category: 'product_quality', rating: 5 },
  { comment: 'গ্যাজেট আইটেমটি খুব ভালো কাজ করছে। সাউন্ড কোয়ালিটি এবং ব্যাটারি ব্যাকআপ দারুণ।', category: 'product_quality', rating: 5 },
  { comment: 'ব্যাগটির জিপার এবং ভেতরের লাইনিং বেশ মজবুত। অনেক জিনিস অনায়াসে রাখা যায়।', category: 'product_quality', rating: 4 },
  { comment: 'কাপড়ের সুতা এবং ডাইং কোয়ালিটি স্ট্যান্ডার্ড মানের। ধোয়ার পরও রঙ ফ্যাকাশে হয়নি।', category: 'product_quality', rating: 5 },
  { comment: 'বডি স্প্রে ও পারফিউমের সুবাস দীর্ঘস্থায়ী। আসল প্রোডাক্ট পেয়েছি।', category: 'product_quality', rating: 5 },
  { comment: 'লেডিস থ্রি-পিসের ওড়না ও সেলোয়ারের কোয়ালিটি প্রত্যাশার চেয়েও ভালো হয়েছে।', category: 'product_quality', rating: 5 },
  { comment: 'কিডস আইটেমটির কাপড় শিশুদের ত্বকের জন্য খুবই সফট ও সুরক্ষিত।', category: 'product_quality', rating: 5 },
  { comment: 'কিচেন গ্যাজেটটি দৈনন্দিন রান্নার কাজে সময় অনেক বাঁচিয়ে দেয়। নিখুঁত প্লাস্টিক ও ব্লেড।', category: 'product_quality', rating: 4 },
  { comment: 'প্যাকেজিং খুলে প্রোডাক্ট হাতে নিয়ে অবাক হয়েছি, ছবির চেয়ে বাস্তবে আরও সুন্দর।', category: 'product_quality', rating: 5 },
  { comment: 'কোয়ালিটি আলহামদুলিল্লাহ খুব ভালো। দাম অনুযায়ী কোয়ালিটিতে কোনো ছাড় দেওয়া হয়নি।', category: 'product_quality', rating: 5 },

  // Delivery Experience (20)
  { comment: 'অর্ডার করার মাত্র ৪৮ ঘণ্টার মধ্যে ডেলিভারি পেয়েছি। দ্রুত ডেলিভারির জন্য ধন্যবাদ।', category: 'delivery', rating: 5 },
  { comment: 'ঢাকার ভেতরে মাত্র ২৪ ঘণ্টায় পার্সেল হাতে পেলাম। ডেলিভারি সার্ভিস সুপার ফাস্ট।', category: 'delivery', rating: 5 },
  { comment: 'ডেলিভারি ম্যান অনেক ভদ্র ছিলেন এবং পার্সেল চেক করার সুযোগ দিয়েছেন।', category: 'delivery', rating: 5 },
  { comment: 'কুরিয়ার ট্র্যাকিং লিংক একদম নির্ভুল ছিল। পার্সেলের অবস্থান সহজে ট্র্যাক করা গেছে।', category: 'delivery', rating: 5 },
  { comment: 'বৃষ্টির মধ্যেও সময়মতো ডেলিভারি নিশ্চিত করেছেন। এমন দ্রুত সার্ভিসের প্রশংসা করি।', category: 'delivery', rating: 5 },
  { comment: 'ঢাকার বাইরে ৩ দিনে ডেলিভারি পাওয়া সত্যি অভাবনীয়। কুরিয়ার সার্ভিস বেশ নির্ভরযোগ্য।', category: 'delivery', rating: 5 },
  { comment: 'ক্যাশ অন ডেলিভারিতে পার্সেল চেক করে টাকা দেওয়ার সুবিধাটি অসাধারণ।', category: 'delivery', rating: 5 },
  { comment: 'ডেলিভারিম্যান কল দিয়ে সুন্দরভাবে ঠিকানা খুঁজে নিয়েছেন। কোনো ঝামেলা হয়নি।', category: 'delivery', rating: 5 },
  { comment: 'ডেলিভারি টাইমিং পারফেক্ট। কথা দেওয়া সময়ের আগেই পার্সেল পৌঁছে গেছে।', category: 'delivery', rating: 5 },
  { comment: 'ফ্রি ডেলিভারি সুবিধার মাধ্যমে অর্ডার দিয়েছিলাম, কোনো বাড়তি ডেলিভারি চার্জ লাগেনি।', category: 'delivery', rating: 5 },
  { comment: 'পার্সেল একদম অক্ষত অবস্থায় পেয়েছি। ডেলিভারি হ্যান্ডলিং অনেক যত্নশীল ছিল।', category: 'delivery', rating: 5 },
  { comment: 'ডেলিভারি আপডেট এসএমএস ও নোটিফিকেশনের মাধ্যমে নিয়মিত পেয়েছি।', category: 'delivery', rating: 5 },
  { comment: 'জরুরি প্রয়োজনে অর্ডার করেছিলাম, রিকোয়েস্ট শুনে দ্রুত পাঠিয়ে দেওয়ার জন্য কৃতজ্ঞ।', category: 'delivery', rating: 5 },
  { comment: 'গ্রামের ঠিকানায় হোম ডেলিভারি দিয়ে গেছে কুরিয়ার। খুব ভালো অভিজ্ঞতা।', category: 'delivery', rating: 5 },
  { comment: 'পার্সেল রিসিভ করার সময় কোনো অতিরিক্ত চার্জ দাবি করা হয়নি। স্বচ্ছ পলিসি।', category: 'delivery', rating: 5 },
  { comment: 'ডেলিভারি প্রসেস খুব সহজ ও ঝামেলাহীন ছিল। রাইডারের ব্যবহার মার্জিত ছিল।', category: 'delivery', rating: 5 },
  { comment: 'সঠিক সময়ে সুন্দর ডেলিভারি। অনলাইন কেনাকাটায় এরকম সার্ভিস পাওয়া ভাগ্যের ব্যাপার।', category: 'delivery', rating: 5 },
  { comment: 'কুরিয়ার হ্যান্ডওভার খুব দ্রুত হয়েছিল। ২ দিনের মাথায় ডেলিভারি পেয়েছি।', category: 'delivery', rating: 4 },
  { comment: 'ডেলিভারিম্যান অপেক্ষা করে পার্সেল খুলতে দিয়েছেন এবং কোনো তাড়া দেননি।', category: 'delivery', rating: 5 },
  { comment: 'আল ফাতিহা ড্রপশিপিং প্ল্যাটফর্মের ডেলিভারি ব্যবস্থাপনা খুবই সংগঠিত। সময়মতো প্রডাক্ট পৌঁছেছে।', category: 'delivery', rating: 5 },

  // Packaging (18)
  { comment: 'প্যাকেজিং ছিলো প্রিমিয়াম ও সিকিউর। বাবল র‍্যাপ দিয়ে মোড়ানো ছিল বলে বিন্দুমাত্র ক্ষতি হয়নি।', category: 'packaging', rating: 5 },
  { comment: 'সুন্দর ও মজবুত বক্সে প্রোডাক্ট দেওয়া হয়েছিল। গিফট দেওয়ার জন্য উপযুক্ত।', category: 'packaging', rating: 5 },
  { comment: 'ডাবল লেয়ার প্যাকেজিং ছিলো, বৃষ্টিতেও ভেতরের প্রোডাক্ট একদম শুকনা ছিল।', category: 'packaging', rating: 5 },
  { comment: 'প্যাকেজিং দেখলেই বোঝা যায় আল ফাতিহা ড্রপশিপিং প্ল্যাটফর্ম কাস্টমারদের গুরুত্ব কতটা দেয়।', category: 'packaging', rating: 5 },
  { comment: 'বক্সের ভেতর প্রডাক্টের সাথে ইনভয়েস ও রিটার্ন পলিসির স্লিপ সুন্দর করে দেওয়া ছিল।', category: 'packaging', rating: 5 },
  { comment: 'সিকিউরিটি টেপ অক্ষত অবস্থায় পেয়েছি। প্যাকেজ টেম্পার হওয়ার কোনো সুযোগ ছিলো না।', category: 'packaging', rating: 5 },
  { comment: 'কাঁচের আইটেম ছিল কিন্তু এমন সুন্দর প্যাকেজিং করা হয়েছিল যে একটুও দাগ লাগেনি।', category: 'packaging', rating: 5 },
  { comment: 'প্যাকেজিং ছিলো সম্পূর্ণ ওয়াটারপ্রুফ এবং ফ্রেশ। দেখেই ভালো লেগেছে।', category: 'packaging', rating: 5 },
  { comment: 'ব্র্যান্ডেড কার্টনে প্যাক করে পাঠানো হয়েছিল। আনবক্সিং অভিজ্ঞতা অসাধারণ ছিলো।', category: 'packaging', rating: 5 },
  { comment: 'পণ্যটি যেভাবে এয়ার-প্যাকেজিং করা হয়েছিল তা সত্যি প্রশংসার দাবিদার।', category: 'packaging', rating: 5 },
  { comment: 'প্যাকেজের গায়ে হ্যান্ডেল উইথ কেয়ার স্টিকার লাগানো ছিলো। কুরিয়ার সাবধানে এনেছে।', category: 'packaging', rating: 5 },
  { comment: 'স্মার্ট ও পরিচ্ছন্ন প্যাকেজিং। প্রিমিয়াম শপের মতো অনুভূতি পাওয়া যায়।', category: 'packaging', rating: 5 },
  { comment: 'ভেতরে সুন্দর সিল করা পলিতে প্রোডাক্ট সুরক্ষিত ছিল। কোনো ডাস্ট পড়েনি।', category: 'packaging', rating: 5 },
  { comment: 'প্যাকেজিং খুব শক্তপোক্ত ছিলো। খুলতেই বেশ সময় লেগেছে, দারুণ সেফটি।', category: 'packaging', rating: 4 },
  { comment: 'উপহার হিসেবে সরাসরি পাঠিয়েছিলাম, তারা সুন্দর প্যাকেজিং দেখে খুব প্রশংসা করেছে।', category: 'packaging', rating: 5 },
  { comment: 'ইলেকট্রনিক্স ডিভাইসের চারপাশে মোটা ফোম দিয়ে প্রটেকশন দেওয়া হয়েছিল।', category: 'packaging', rating: 5 },
  { comment: 'প্যাকেজিং অত্যন্ত আকর্ষণীয় ও সুরক্ষিত। কোনো পণ্যে এতটুকু ভাঁজও পড়েনি।', category: 'packaging', rating: 5 },
  { comment: 'আল ফাতিহা ড্রপশিপিং প্ল্যাটফর্মের স্ট্যান্ডার্ড প্যাকেজিং অন্য যেকোনো শপের চেয়ে এগিয়ে।', category: 'packaging', rating: 5 },

  // Customer Support (18)
  { comment: 'কাস্টমার কেয়ারের আচরণ অত্যন্ত আন্তরিক। সাইজ নির্বাচনে খুব সুন্দরভাবে গাইড করেছেন।', category: 'support', rating: 5 },
  { comment: 'মেসেজ দেওয়ার সাথে সাথেই রেসপন্স পেয়েছি। হেল্পলাইনের সার্ভিস খুবই অ্যাক্টিভ।', category: 'support', rating: 5 },
  { comment: 'অর্ডারের পর কাস্টমার সাপোর্ট টিম থেকে ফোন দিয়ে ঠিকানা ভেরিফাই করে নিয়েছিল।', category: 'support', rating: 5 },
  { comment: 'আমার ডেলিভারি ডেট পরিবর্তনের দরকার ছিলো, সাপোর্ট টিম সাথে সাথে অ্যাডজাস্ট করেছে।', category: 'support', rating: 5 },
  { comment: 'যে কোনো সমস্যায় তাদের সাপোর্ট সেন্টারে যোগাযোগ করলে দ্রুত সমাধান পাওয়া যায়।', category: 'support', rating: 5 },
  { comment: 'রিসেলার হিসেবে সাপোর্ট টিকিট ওপেন করেছিলাম, মাত্র ২০ মিনিটে উত্তর পেয়েছি।', category: 'support', rating: 5 },
  { comment: 'খুবই বিনয়ী ও পেশাদার কাস্টমার সাপোর্ট। গ্রাহকের সন্তুষ্টি নিশ্চিত করতে আন্তরিক।', category: 'support', rating: 5 },
  { comment: 'সাইজ নিয়ে দ্বিধায় ছিলাম, তারা সঠিক মেজারমেন্ট চার্ট পাঠিয়ে নিশ্চিত করেছেন।', category: 'support', rating: 5 },
  { comment: 'অর্ডার কনফার্মেশন থেকে শুরু করে ডেলিভারি পর্যন্ত নিয়মিত আপডেট দিয়ে সহযোগিতা করেছে।', category: 'support', rating: 5 },
  { comment: 'সাপোর্ট এজেন্টের ব্যবহার খুব ভালো লাগলো। কোনো বিরক্তি ছাড়াই সব প্রশ্নের উত্তর দিয়েছেন।', category: 'support', rating: 5 },
  { comment: 'রাত ১০টায় মেসেজ দিয়েও উত্তর পেয়েছি। ২৪/৭ ডেডিকেটেড সাপোর্টের প্রমাণ পেলাম।', category: 'support', rating: 5 },
  { comment: 'ডেলিভারি একটু দেরিতে হওয়ার সম্ভাবনা থাকায় আগেই কল দিয়ে জানিয়েছিল। সততা ভালো লেগেছে।', category: 'support', rating: 4 },
  { comment: 'সাপোর্ট এক্সিকিউটিভ অত্যন্ত হেল্পফুল ও প্রফেশনাল। এমন সাপোর্ট পেলে কেনাকাটা আনন্দদায়ক হয়।', category: 'support', rating: 5 },
  { comment: 'রিসেলিং টিমের সাপোর্ট দুর্দান্ত। নতুন রিসেলারদের খুব ভালোভাবে বুঝিয়ে দেন।', category: 'support', rating: 5 },
  { comment: 'ফোন কলে খুবই পরিষ্কার করে পণ্য ও ডেলিভারি সম্পর্কে তথ্য দিয়েছেন।', category: 'support', rating: 5 },
  { comment: 'যেকোনো জিজ্ঞাসায় হেল্পলাইন থেকে তাৎক্ষণিক সমাধান পেয়েছি। ধন্যবাদ টিমকে।', category: 'support', rating: 5 },
  { comment: 'রিভিউ পলিসি ও এক্সচেঞ্জ প্রসেস নিয়ে বিস্তারিত বুঝিয়ে দিয়েছেন। খুবই সন্তুষ্ট।', category: 'support', rating: 5 },
  { comment: 'গ্রাহকদের মূল্যায়ন করার মানসিকতা এই শপের সবথেকে বড় শক্তি।', category: 'support', rating: 5 },

  // Shopping & Reseller Experience (16)
  { comment: 'আল ফাতিহা ড্রপশিপিং প্ল্যাটফর্মে কেনাকাটা করার অভিজ্ঞতা অত্যন্ত চমৎকার ও সহজ।', category: 'shopping_experience', rating: 5 },
  { comment: 'রিসেলার হিসেবে ঘরে বসে আয় করার এমন বিশ্বস্ত প্ল্যাটফর্ম সত্যিই প্রশংসনীয়।', category: 'shopping_experience', rating: 5 },
  { comment: 'ওয়েবসাইটে অর্ডার করা খুব সহজ এবং দ্রুত। মোবাইল ফ্রেন্ডলি ইন্টারফেস।', category: 'shopping_experience', rating: 5 },
  { comment: 'অর্ডার সম্পন্ন হওয়ার পর লাভ সময়মতো ওয়ালেটে জমা হয়েছে এবং সহজে উইথড্র করেছি।', category: 'shopping_experience', rating: 5 },
  { comment: 'পণ্যের ছবি ও ডেসক্রিপশন ডাউনলোড করে সোশ্যাল মিডিয়ায় মার্কেটিং করা খুব সহজ হয়েছে।', category: 'shopping_experience', rating: 5 },
  { comment: 'কাস্টমারদের কাছে নির্ভয়ে প্রোডাক্ট বিক্রি করতে পারি কারণ কোয়ালিটিতে কোনো ছাড় নেই।', category: 'shopping_experience', rating: 5 },
  { comment: 'ক্যাশ অন ডেলিভারি সুবিধা থাকায় কাস্টমাররা নিশ্চিন্তে অর্ডার করতে পারে।', category: 'shopping_experience', rating: 5 },
  { comment: '৩টি সফল ডেলিভারি শেষ করার পর ফ্রি ডেলিভারি চালু হয়েছে, এখন বিক্রি আরও বেড়েছে।', category: 'shopping_experience', rating: 5 },
  { comment: 'প্রোডাক্ট ভ্যারাইটি এবং স্টক সবসময় রেডি থাকে। রিসেলিং বিজনেসে দারুণ সুবিধা পাচ্ছি।', category: 'shopping_experience', rating: 5 },
  { comment: 'কোনো হিডেন চার্জ নেই, যা অর্ডার করার সময় দেখায় ঠিক তাই বিল আসে।', category: 'shopping_experience', rating: 5 },
  { comment: 'মোবাইল থেকে খুব স্মুথলি ব্রাউজ করা যায়, সাইটের স্পিড অনেক ভালো।', category: 'shopping_experience', rating: 5 },
  { comment: 'একটি বিশ্বস্ত প্ল্যাটফর্ম যেখানে অর্ডার নিয়ে কোনো দুশ্চিন্তা করতে হয় না।', category: 'shopping_experience', rating: 5 },
  { comment: 'রিসেলার ড্যাশবোর্ডে আয়ের হিসাব এবং ট্রানজাকশন হিস্ট্রি খুব পরিষ্কার ও স্বচ্ছ।', category: 'shopping_experience', rating: 5 },
  { comment: 'অনলাইন কেনাকাটার প্রতি আস্থা ফিরে পাওয়ার মতো একটি শপ। শুভকামনা রইলো।', category: 'shopping_experience', rating: 5 },
  { comment: 'এআই এজেন্ট সাবস্ক্রিপশন নিয়ে প্রোডাক্ট আপলোড ও মার্কেটিং অটোমেশন অনেক সহজ হয়েছে।', category: 'shopping_experience', rating: 5 },
  { comment: 'বাংলাদেশের সেরা ড্রপশিপিং ও অনলাইন শপ। ভবিষ্যতেও সাথে থাকবো ইনশাআল্লাহ।', category: 'shopping_experience', rating: 5 },
];

const negativeReviewComments: {
  comment: string;
  category: SampleDemoReview['category'];
  rating: number;
}[] = [
  {
    comment:
      'কুরিয়ার সার্ভিসের কারণে ডেলিভারি হতে ১ দিন বাড়তি সময় লেগেছিল। তবে সাপোর্ট টিম নিয়মিত যোগাযোগ রেখে পার্সেলটি নিশ্চিত করেছে। পণ্যের মান ভালো।',
    category: 'delivery',
    rating: 3,
  },
  {
    comment:
      'সাইজটি আমার জন্য সামান্য একটু ঢিলে হয়েছিল, পরবর্তীতে কাস্টমার সাপোর্টে যোগাযোগ করে সাইজ এক্সচেঞ্জ করে নিয়েছি। ডেলিভারি ও প্যাকেজিং ভালো ছিল।',
    category: 'product_quality',
    rating: 3,
  },
  {
    comment:
      'কুরিয়ার পরিবহনের সময় বাইরের কার্টন বক্সের এক কোণা সামান্য চাপ খাওয়া ছিল, তবে ভেতরের বাবল র‍্যাপের কারণে পণ্য একদম সুরক্ষিত ও অক্ষত ছিল।',
    category: 'packaging',
    rating: 3,
  },
];

const demoReviewerNames = [
  'তানভীর আহমেদ', 'রাকিবুল হাসান', 'নাসরিন সুলতানা', 'আব্দুল করিম', 'শায়লা আক্তার',
  'মাহমুদুর রহমান', 'ফাহমিদা হক', 'কামরুল ইসলাম', 'ফারহানা ইয়াসমিন', 'মেহেদী হাসান',
  'আফরিন চৌধুরী', 'সোহেল রানা', 'ফারুক হোসেন', 'নাসিমা খাতুন', 'জাহিদ হাসান',
  'আরিফুল ইসলাম', 'রুমানা পারভীন', 'নাজমুল হুদা', 'তানিয়া রহমান', 'সাইফুল ইসলাম',
  'শাহরিয়ার নাফিস', 'সাদিয়া ইসলাম', 'ইমরান খান', 'রেহানা বেগম', 'ইকবাল মাহমুদ',
  'তাসলিমা জাহান', 'মোস্তাফিজুর রহমান', 'শাহনাজ পারভীন', 'মামুনুর রশীদ', 'সুমাইয়া আক্তার',
];

/**
 * Builds the complete list of 100 sample reviews:
 * - 97 Positive Reviews
 * - 3 Negative Reviews
 */
export function generateSampleDemoReviews(): SampleDemoReview[] {
  const list: SampleDemoReview[] = [];

  // Generate 97 positive reviews
  for (let i = 0; i < 97; i++) {
    const template = positiveReviewComments[i % positiveReviewComments.length];
    const reviewerName = demoReviewerNames[i % demoReviewerNames.length];
    const day = (i % 28) + 1;
    const month = ((i % 10) + 1).toString().padStart(2, '0');
    const dateStr = `2026-${month}-${day.toString().padStart(2, '0')}`;

    list.push({
      id: `DEMO-REV-POS-${(i + 1).toString().padStart(3, '0')}`,
      rating: template.rating,
      isPositive: true,
      category: template.category,
      commentBn: template.comment,
      reviewerLabelBn: reviewerName,
      dateStr,
      isDemoReview: true,
    });
  }

  // Generate 3 negative reviews
  negativeReviewComments.forEach((neg, idx) => {
    const reviewerName = demoReviewerNames[(idx + 15) % demoReviewerNames.length];
    const dateStr = `2026-10-${(10 + idx * 3).toString().padStart(2, '0')}`;

    list.push({
      id: `DEMO-REV-NEG-${(idx + 1).toString().padStart(3, '0')}`,
      rating: neg.rating,
      isPositive: false,
      category: neg.category,
      commentBn: neg.comment,
      reviewerLabelBn: reviewerName,
      dateStr,
      isDemoReview: true,
    });
  });

  return list;
}

export const SAMPLE_DEMO_REVIEWS: SampleDemoReview[] = generateSampleDemoReviews();
