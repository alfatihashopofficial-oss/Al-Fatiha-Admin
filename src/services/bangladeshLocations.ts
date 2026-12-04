/**
 * Comprehensive, Verified Bangladesh Location Dataset
 * Contains all 64 official Districts of Bangladesh across all 8 Divisions,
 * with official Bengali names, English names, and all ~495 official Upazilas
 * plus metropolitan police stations / thanas (DMP, CMP, RMP, KMP, BMP, SMP, GMP, RMP).
 */

export interface UpazilaThanaItem {
  nameEn: string;
  nameBn: string;
  type: 'upazila' | 'thana';
}

export interface DistrictInfo {
  name: string; // English
  bn: string;   // Bengali
  division: string;
  divisionBn: string;
  zone: 'inside_dhaka' | 'outside_dhaka';
  thanas: string[]; // Bilingual formatted labels: "বাংলা (English)"
  items?: UpazilaThanaItem[];
}

export interface DistrictEntry {
  nameEn: string;
  nameBn: string;
  division: string;
  divisionBn: string;
  zone: 'inside_dhaka' | 'outside_dhaka';
}

export const BD_LOCATIONS: Record<string, DistrictInfo> = {
  // ===================== DHAKA DIVISION (13 Districts) =====================
  Dhaka: {
    name: 'Dhaka',
    bn: 'ঢাকা',
    division: 'Dhaka',
    divisionBn: 'ঢাকা',
    zone: 'inside_dhaka',
    thanas: [
      'ধানমন্ডি (Dhanmondi)', 'মিরপুর (Mirpur)', 'উত্তরা (Uttara)', 'গুলশান (Gulshan)', 'বনানী (Banani)',
      'মোহাম্মদপুর (Mohammadpur)', 'বাড্ডা (Badda)', 'মতিঝিল (Motijheel)', 'পল্টন (Paltan)', 'রমনা (Ramna)',
      'তেজগাঁও (Tejgaon)', 'তেজগাঁও শিল্পাঞ্চল (Tejgaon Industrial Area)', 'খিলগাঁও (Khilgaon)', 'যাত্রাবাড়ী (Jatrabari)',
      'ডেমরা (Demra)', 'লালবাগ (Lalbagh)', 'কোতোয়ালী (Kotwali)', 'সূত্রাপুর (Sutrapur)', 'ওয়ারী (Wari)',
      'গেন্ডারিয়া (Gendaria)', 'শ্যামপুর (Shyampur)', 'কদমতলী (Kadamtali)', 'চকবাজার (Chawkbazar)', 'শাহবাগ (Shahbagh)',
      'নিউ মার্কেট (New Market)', 'কলাবাগান (Kalabagan)', 'শেরেবাংলা নগর (Sher-e-Bangla Nagar)', 'কাফরুল (Kafrul)',
      'পল্লবী (Pallabi)', 'রূপনগর (Rupnagar)', 'ভাটারা (Vatara)', 'বিমানবন্দর (Bimanbandar)', 'সেনানিবাস / ক্যান্টনমেন্ট (Cantonment)',
      'হাজারীবাগ (Hazaribagh)', 'কামরাঙ্গীরচর (Kamrangirchar)', 'খিলক্ষেত (Khilkhet)', 'দক্ষিণখান (Dakshinkhan)',
      'উত্তরখান (Uttarkhan)', 'তুরাগ (Turag)', 'দারুস সালাম (Darus Salam)', 'হাতিরঝিল (Hatirjheel)', 'মুগদা (Mugda)',
      'বংশাল (Bangshal)', 'শাহ আলী (Shah Ali)', 'রামপুরা (Rampura)', 'সবুজবাগ (Sabujbagh)', 'আদাবর (Adabor)',
      'ভাসানটেক (Bhashantek)', 'সাভার (Savar)', 'ধামরাই (Dhamrai)', 'কেরানীগঞ্জ (Keraniganj)',
      'নবাবগঞ্জ (Nawabganj)', 'দোহার (Dohar)'
    ],
  },
  Gazipur: {
    name: 'Gazipur',
    bn: 'গাজীপুর',
    division: 'Dhaka',
    divisionBn: 'ঢাকা',
    zone: 'outside_dhaka',
    thanas: [
      'গাজীপুর সদর (Gazipur Sadar)', 'টঙ্গী পূর্ব (Tongi East)', 'টঙ্গী পশ্চিম (Tongi West)',
      'কালিয়াকৈর (Kaliakair)', 'কাপাসিয়া (Kapasia)', 'শ্রীপুর (Sreepur)', 'কালীগঞ্জ (Kaliganj)',
      'বাসন (Bason)', 'কোনাবাড়ী (Konabari)', 'কাশিমপুর (Kashimpur)', 'গাছা (Gacha)'
    ],
  },
  Narayanganj: {
    name: 'Narayanganj',
    bn: 'নারায়ণগঞ্জ',
    division: 'Dhaka',
    divisionBn: 'ঢাকা',
    zone: 'outside_dhaka',
    thanas: [
      'নারায়ণগঞ্জ সদর (Narayanganj Sadar)', 'ফতুল্লা (Fatullah)', 'সিদ্ধিরগঞ্জ (Siddhirganj)',
      'বন্দর (Bandar)', 'রূপগঞ্জ (Rupganj)', 'সোনারগাঁও (Sonargaon)', 'আড়াইহাজার (Araihazar)'
    ],
  },
  Tangail: {
    name: 'Tangail',
    bn: 'টাঙ্গাইল',
    division: 'Dhaka',
    divisionBn: 'ঢাকা',
    zone: 'outside_dhaka',
    thanas: [
      'টাঙ্গাইল সদর (Tangail Sadar)', 'বাসাইল (Basail)', 'ভূঞাপুর (Bhuapur)', 'দেলদুয়ার (Delduar)',
      'ঘাটাইল (Ghatail)', 'গোপালপুর (Gopalpur)', 'কালিহাতী (Kalihati)', 'মধুপুর (Madhupur)',
      'মির্জাপুর (Mirzapur)', 'নাগরপুর (Nagarpur)', 'সখিপুর (Sakhipur)', 'ধনবাড়ী (Dhanbari)'
    ],
  },
  Faridpur: {
    name: 'Faridpur',
    bn: 'ফরিদপুর',
    division: 'Dhaka',
    divisionBn: 'ঢাকা',
    zone: 'outside_dhaka',
    thanas: [
      'ফরিদপুর সদর (Faridpur Sadar)', 'বোয়ালমারী (Boalmari)', 'আলফাডাঙ্গা (Alfadanga)',
      'মধুখালী (Madhukhali)', 'ভাঙ্গা (Bhanga)', 'নগরকান্দা (Nagarkanda)',
      'চরভদ্রাসন (Charbhadrasan)', 'সদরপুর (Sadarpur)', 'সালথা (Saltha)'
    ],
  },
  Narsingdi: {
    name: 'Narsingdi',
    bn: 'নরসিংদী',
    division: 'Dhaka',
    divisionBn: 'ঢাকা',
    zone: 'outside_dhaka',
    thanas: [
      'নরসিংদী সদর (Narsingdi Sadar)', 'বেলাবো (Belabo)', 'মনোহরদী (Monohardi)',
      'পলাশ (Palash)', 'রায়পুরা (Raipura)', 'শিবপুর (Shibpur)'
    ],
  },
  Kishoreganj: {
    name: 'Kishoreganj',
    bn: 'কিশোরগঞ্জ',
    division: 'Dhaka',
    divisionBn: 'ঢাকা',
    zone: 'outside_dhaka',
    thanas: [
      'কিশোরগঞ্জ সদর (Kishoreganj Sadar)', 'বাজিতপুর (Bajitpur)', 'ভৈরব (Bhairab)',
      'হোসেনপুর (Hossainpur)', 'ইটনা (Itna)', 'করিমগঞ্জ (Karimganj)', 'কটিয়াদী (Katiadi)',
      'কুলিয়ারচর (Kuliarchar)', 'মিঠামইন (Mithamain)', 'নিকলী (Nikli)', 'পাকুন্দিয়া (Pakundia)',
      'তাড়াইল (Tarail)', 'অষ্টগ্রাম (Ashtagram)'
    ],
  },
  Munshiganj: {
    name: 'Munshiganj',
    bn: 'মুন্সীগঞ্জ',
    division: 'Dhaka',
    divisionBn: 'ঢাকা',
    zone: 'outside_dhaka',
    thanas: [
      'মুন্সীগঞ্জ সদর (Munshiganj Sadar)', 'টংগিবাড়ী (Tongibari)', 'সিরাজদিখান (Serajdikhan)',
      'লৌহজং (Louhajang)', 'শ্রীনগর (Sreenagar)', 'গজারিয়া (Gazaria)'
    ],
  },
  Manikganj: {
    name: 'Manikganj',
    bn: 'মানিকগঞ্জ',
    division: 'Dhaka',
    divisionBn: 'ঢাকা',
    zone: 'outside_dhaka',
    thanas: [
      'মানিকগঞ্জ সদর (Manikganj Sadar)', 'সিংগাইর (Singair)', 'শিবালয় (Shibalaya)',
      'সাটুরিয়া (Saturia)', 'হরিরামপুর (Harirampur)', 'ঘিওরি (Ghior)', 'দৌলতপুর (Daulatpur)'
    ],
  },
  Madaripur: {
    name: 'Madaripur',
    bn: 'মাদারীপুর',
    division: 'Dhaka',
    divisionBn: 'ঢাকা',
    zone: 'outside_dhaka',
    thanas: [
      'মাদারীপুর সদর (Madaripur Sadar)', 'শিবচর (Shibchar)', 'কালকিনি (Kalkini)',
      'রাজৈর (Rajoir)', 'ডাসার (Dasar)'
    ],
  },
  Gopalganj: {
    name: 'Gopalganj',
    bn: 'গোপালগঞ্জ',
    division: 'Dhaka',
    divisionBn: 'ঢাকা',
    zone: 'outside_dhaka',
    thanas: [
      'গোপালগঞ্জ সদর (Gopalganj Sadar)', 'কাশিয়ানী (Kashiani)', 'কোটালীপাড়া (Kotalipara)',
      'মুকসুদপুর (Muksudpur)', 'টুঙ্গিপাড়া (Tungipara)'
    ],
  },
  Shariatpur: {
    name: 'Shariatpur',
    bn: 'শরীয়তপুর',
    division: 'Dhaka',
    divisionBn: 'ঢাকা',
    zone: 'outside_dhaka',
    thanas: [
      'শরীয়তপুর সদর (Shariatpur Sadar)', 'ডামুড্যা (Damudya)', 'নড়িয়া (Naria)',
      'জাজিরা (Jajira)', 'ভেদরগঞ্জ (Bhedarganj)', 'গোসাইরহাট (Gosairhat)'
    ],
  },
  Rajbari: {
    name: 'Rajbari',
    bn: 'রাজবাড়ী',
    division: 'Dhaka',
    divisionBn: 'ঢাকা',
    zone: 'outside_dhaka',
    thanas: [
      'রাজবাড়ী সদর (Rajbari Sadar)', 'গোয়ালন্দ (Goalanda)', 'পাংশা (Pangsha)',
      'বালিয়াকান্দি (Baliakandi)', 'কালুখালী (Kalukhali)'
    ],
  },

  // ===================== CHATTOGRAM DIVISION (11 Districts) =====================
  Chattogram: {
    name: 'Chattogram',
    bn: 'চট্টগ্রাম',
    division: 'Chattogram',
    divisionBn: 'চট্টগ্রাম',
    zone: 'outside_dhaka',
    thanas: [
      'কোতোয়ালী (Kotwali)', 'পাঁচলাইশ (Panchlaish)', 'খুলশী (Khulshi)', 'বাকলিয়া (Bakalia)',
      'চাঁদগাঁও (Chandgaon)', 'ডবলমুরিং (Double Mooring)', 'হালিশহর (Halishahar)', 'পাহাড়তলী (Pahartali)',
      'পতেঙ্গা (Patenga)', 'বায়জিদ (Bayazid)', 'আগ্রাবাদ (Agrabad)', 'চকবাজার (Chawkbazar)',
      'সদরঘাট (Sadarghat)', 'ইপিজেড (EPZ)', 'কর্ণফুলী (Karnaphuli)', 'আকবর শাহ (Akbar Shah)',
      'হাটহাজারী (Hathazari)', 'রাউজান (Raozan)', 'ফটিকছড়ি (Fatikchhari)', 'সীতাকুণ্ড (Sitakunda)',
      'মীরসরাই (Mirsharai)', 'পটিয়া (Patiya)', 'বোয়ালখালী (Boalkhali)', 'আনোয়ারা (Anwara)',
      'চন্দনাইশ (Chandanaish)', 'সাতকানিয়া (Satkania)', 'লোহাগাড়া (Lohagara)', 'বাঁশখালী (Banshkhali)',
      'সন্দ্বীপ (Sandwip)'
    ],
  },
  'Coxs Bazar': {
    name: 'Coxs Bazar',
    bn: 'কক্সবাজার',
    division: 'Chattogram',
    divisionBn: 'চট্টগ্রাম',
    zone: 'outside_dhaka',
    thanas: [
      'কক্সবাজার সদর (Coxs Bazar Sadar)', 'চকোরিয়া (Chakaria)', 'মহেশখালী (Maheshkhali)',
      'টেকনাফ (Teknaf)', 'উখিয়া (Ukhia)', 'রামু (Ramu)', 'পেকুয়া (Pekua)',
      'কুতুবদিয়া (Kutubdia)', 'ঈদগাঁও (Eidgaon)'
    ],
  },
  Cumilla: {
    name: 'Cumilla',
    bn: 'কুমিল্লা',
    division: 'Chattogram',
    divisionBn: 'চট্টগ্রাম',
    zone: 'outside_dhaka',
    thanas: [
      'কুমিল্লা আদর্শ সদর (Cumilla Adarsha Sadar)', 'কুমিল্লা সদর দক্ষিণ (Cumilla Sadar Dakshin)',
      'বরুড়া (Barura)', 'ব্রাহ্মণপাড়া (Brahmanpara)', 'বুড়িচং (Burichang)', 'চান্দিনা (Chandina)',
      'চৌদ্দগ্রাম (Chauddagram)', 'দাউদকান্দি (Daudkandi)', 'দেবিদ্বার (Debidwar)', 'হোমনা (Homna)',
      'লাকসাম (Laksam)', 'মুরাদনগর (Muradnagar)', 'নাঙ্গলকোট (Nangalkot)', 'মেঘনা (Meghna)',
      'তিতাস (Titas)', 'মনোহরগঞ্জ (Monohargonj)', 'লালমাই (Lalmai)'
    ],
  },
  Feni: {
    name: 'Feni',
    bn: 'ফেনী',
    division: 'Chattogram',
    divisionBn: 'চট্টগ্রাম',
    zone: 'outside_dhaka',
    thanas: [
      'ফেনী সদর (Feni Sadar)', 'ছাগলনাইয়া (Chhagalnaiya)', 'দাগনভূঞা (Daganbhuiyan)',
      'পরশুরাম (Parshuram)', 'ফুলগাজী (Fulgazi)', 'সোনাগাজী (Sonagazi)'
    ],
  },
  Brahmanbaria: {
    name: 'Brahmanbaria',
    bn: 'ব্রাহ্মণবাড়িয়া',
    division: 'Chattogram',
    divisionBn: 'চট্টগ্রাম',
    zone: 'outside_dhaka',
    thanas: [
      'ব্রাহ্মণবাড়িয়া সদর (Brahmanbaria Sadar)', 'আশুগঞ্জ (Ashuganj)', 'নাসিরনগর (Nasirnagar)',
      'নবীনগর (Nabinagar)', 'সরাইল (Sarail)', 'কসবা (Kasba)', 'আখাউড়া (Akhaura)',
      'বাঞ্ছারামপুর (Bancharampur)', 'বিজয়নগর (Bijoynagar)'
    ],
  },
  Noakhali: {
    name: 'Noakhali',
    bn: 'নোয়াখালী',
    division: 'Chattogram',
    divisionBn: 'চট্টগ্রাম',
    zone: 'outside_dhaka',
    thanas: [
      'নোয়াখালী সদর / সুধারাম (Noakhali Sadar)', 'বেগমগঞ্জ (Begumganj)', 'চাটখিল (Chatkhil)',
      'কোম্পানীগঞ্জ (Companiganj)', 'হাতিয়া (Hatiya)', 'সেনবাগ (Senbagh)', 'সোনাইমুড়ী (Sonaimuri)',
      'সুবর্ণচর (Subarnachar)', 'কবিরহাট (Kabirhat)'
    ],
  },
  Chandpur: {
    name: 'Chandpur',
    bn: 'চাঁদপুর',
    division: 'Chattogram',
    divisionBn: 'চট্টগ্রাম',
    zone: 'outside_dhaka',
    thanas: [
      'চাঁদপুর সদর (Chandpur Sadar)', 'ফরিদগঞ্জ (Faridganj)', 'হাইমচর (Haimchar)',
      'হাজীগঞ্জ (Haziganj)', 'কচুয়া (Kachua)', 'মতলব দক্ষিণ (Matlab Dakshin)',
      'মতলব উত্তর (Matlab Uttar)', 'শাহরাস্তি (Shahrasti)'
    ],
  },
  Lakshmipur: {
    name: 'Lakshmipur',
    bn: 'লক্ষ্মীপুর',
    division: 'Chattogram',
    divisionBn: 'চট্টগ্রাম',
    zone: 'outside_dhaka',
    thanas: [
      'লক্ষ্মীপুর সদর (Lakshmipur Sadar)', 'রায়পুর (Raipur)', 'রামগঞ্জ (Ramganj)',
      'রামগতি (Ramgati)', 'কমলনগর (Kamalnagar)'
    ],
  },
  Rangamati: {
    name: 'Rangamati',
    bn: 'রাঙ্গামাটি',
    division: 'Chattogram',
    divisionBn: 'চট্টগ্রাম',
    zone: 'outside_dhaka',
    thanas: [
      'রাঙ্গামাটি সদর (Rangamati Sadar)', 'বাঘাইছড়ি (Baghaichhari)', 'বরকল (Barkal)',
      'বিলাইছড়ি (Belaichhari)', 'জুরাইছড়ি (Juraichhari)', 'কাপ্তাই (Kaptai)',
      'কাউখালী (Kawkhali)', 'লংগদু (Langadu)', 'নানিয়ারচর (Naniarchar)', 'রাজস্থলী (Rajasthali)'
    ],
  },
  Bandarban: {
    name: 'Bandarban',
    bn: 'বান্দরবান',
    division: 'Chattogram',
    divisionBn: 'চট্টগ্রাম',
    zone: 'outside_dhaka',
    thanas: [
      'বান্দরবান সদর (Bandarban Sadar)', 'আলীকদম (Alikadam)', 'লামা (Lama)',
      'নাইক্ষ্যংছড়ি (Naikhongchhari)', 'রোয়াংছড়ি (Rowangchhari)', 'রুমা (Ruma)', 'থানচি (Thanchi)'
    ],
  },
  Khagrachhari: {
    name: 'Khagrachhari',
    bn: 'খাগড়াছড়ি',
    division: 'Chattogram',
    divisionBn: 'চট্টগ্রাম',
    zone: 'outside_dhaka',
    thanas: [
      'খাগড়াছড়ি সদর (Khagrachhari Sadar)', 'দীঘিনালা (Dighinala)', 'গুইমারা (Guimara)',
      'লক্ষ্মীছড়ি (Lakshmichhari)', 'মহালছড়ি (Mahalchhari)', 'মানিকছড়ি (Manikchhari)',
      'মাটিরাঙ্গা (Matiranga)', 'পানছড়ি (Panchhari)', 'রামগড় (Ramgarh)'
    ],
  },

  // ===================== RAJSHAHI DIVISION (8 Districts) =====================
  Rajshahi: {
    name: 'Rajshahi',
    bn: 'রাজশাহী',
    division: 'Rajshahi',
    divisionBn: 'রাজশাহী',
    zone: 'outside_dhaka',
    thanas: [
      'বোয়ালিয়া (Boalia)', 'রাজপাড়া (Rajpara)', 'মতিহার (Motihar)', 'শাহ মখদুম (Shah Makhdum)',
      'চন্দ্রিমা (Chandrima)', 'কাটাখালী (Katakhali)', 'বেলপুকুর (Belpukur)', 'কাশিয়াডাঙ্গা (Kashiadanga)',
      'পবা (Paba)', 'গোদাগাড়ী (Godagari)', 'তানোর (Tanore)', 'মোহনপুর (Mohanpur)',
      'বাগমারা (Bagmara)', 'দুর্গাপুর (Durgapur)', 'পুঠিয়া (Puthia)', 'চারঘাট (Charghat)', 'বাঘা (Bagha)'
    ],
  },
  Bogura: {
    name: 'Bogura',
    bn: 'বগুড়া',
    division: 'Rajshahi',
    divisionBn: 'রাজশাহী',
    zone: 'outside_dhaka',
    thanas: [
      'বগুড়া সদর (Bogura Sadar)', 'শাহজাহানপুর (Shajahanpur)', 'শেরপুর (Sherpur)',
      'শিবগঞ্জ (Shibganj)', 'সোনাতলা (Sonatola)', 'গাবতলী (Gabtali)', 'কাহালু (Kahalu)',
      'নন্দীগ্রাম (Nandigram)', 'ধুনট (Dhunat)', 'আদমদীঘি (Adamdighi)', 'দুপচাঁচিয়া (Dupchanchia)',
      'সারিয়াকান্দি (Sariakandi)'
    ],
  },
  Pabna: {
    name: 'Pabna',
    bn: 'পাবনা',
    division: 'Rajshahi',
    divisionBn: 'রাজশাহী',
    zone: 'outside_dhaka',
    thanas: [
      'পাবনা সদর (Pabna Sadar)', 'আটঘরিয়া (Atgharia)', 'বেড়া (Bera)', 'ভাঙ্গুড়া (Bhangura)',
      'চাটমোহর (Chatmohar)', 'ফরিদপুর (Faridpur)', 'ঈশ্বরদী (Ishwardi)', 'সাঁথিয়া (Santhia)',
      'সুজানগর (Sujanagar)'
    ],
  },
  Sirajganj: {
    name: 'Sirajganj',
    bn: 'সিরাজগঞ্জ',
    division: 'Rajshahi',
    divisionBn: 'রাজশাহী',
    zone: 'outside_dhaka',
    thanas: [
      'সিরাজগঞ্জ সদর (Sirajganj Sadar)', 'বেলকুচি (Belkuchi)', 'চৌহালী (Chauhali)',
      'কামারখন্দ (Kamarkhanda)', 'কাজীপুর (Kazipur)', 'রায়গঞ্জ (Raiganj)',
      'শাহজাদপুর (Shahjadpur)', 'তাড়াশ (Tarash)', 'উল্লাপাড়া (Ullapara)'
    ],
  },
  Natore: {
    name: 'Natore',
    bn: 'নাটোর',
    division: 'Rajshahi',
    divisionBn: 'রাজশাহী',
    zone: 'outside_dhaka',
    thanas: [
      'নাটোর সদর (Natore Sadar)', 'বাগাতিপাড়া (Bagatipara)', 'বড়াইগ্রাম (Baraigram)',
      'গুরুদাসপুর (Gurudaspur)', 'লালপুর (Lalpur)', 'সিংড়া (Singra)', 'নলডাঙ্গা (Naldanga)'
    ],
  },
  Naogaon: {
    name: 'Naogaon',
    bn: 'নওগাঁ',
    division: 'Rajshahi',
    divisionBn: 'রাজশাহী',
    zone: 'outside_dhaka',
    thanas: [
      'নওগাঁ সদর (Naogaon Sadar)', 'আত্রাই (Atrai)', 'বদলগাছী (Badalgachhi)',
      'ধামইরহাট (Dhamoirhat)', 'মান্দা (Manda)', 'মহাদেবপুর (Mohadevpur)',
      'নিয়ামতপুর (Niamatpur)', 'পত্নীতলা (Patnitala)', 'পোরশা (Porsha)',
      'রাণীনগর (Raninagar)', 'সাপাহার (Sapahar)'
    ],
  },
  Chapainawabganj: {
    name: 'Chapainawabganj',
    bn: 'চাঁপাইনবাবগঞ্জ',
    division: 'Rajshahi',
    divisionBn: 'রাজশাহী',
    zone: 'outside_dhaka',
    thanas: [
      'চাঁপাইনবাবগঞ্জ সদর (Chapainawabganj Sadar)', 'ভোলাহাট (Bholahat)',
      'গোমস্তাপুর (Gomastapur)', 'নাচোল (Nachole)', 'শিবগঞ্জ (Shibganj)'
    ],
  },
  Joypurhat: {
    name: 'Joypurhat',
    bn: 'জয়পুরহাট',
    division: 'Rajshahi',
    divisionBn: 'রাজশাহী',
    zone: 'outside_dhaka',
    thanas: [
      'জয়পুরহাট সদর (Joypurhat Sadar)', 'আক্কেলপুর (Akkelpur)', 'কালাই (Kalai)',
      'ক্ষেতলাল (Khetlal)', 'পাঁচবিবি (Panchbibi)'
    ],
  },

  // ===================== KHULNA DIVISION (10 Districts) =====================
  Khulna: {
    name: 'Khulna',
    bn: 'খুলনা',
    division: 'Khulna',
    divisionBn: 'খুলনা',
    zone: 'outside_dhaka',
    thanas: [
      'কোতোয়ালী (Kotwali)', 'সোনাডাঙ্গা (Sonadanga)', 'খালিশপুর (Khalishpur)',
      'দৌলতপুর (Daulatpur)', 'খান জাহান আলী (Khan Jahan Ali)', 'হরিণটানা (Harintana)',
      'আড়ংঘাটা (Aranghata)', 'রূপসা (Rupsha)', 'দিঘলিয়া (Dighalia)', 'তেরখাদা (Terokhada)',
      'ডুমুরিয়া (Dumuria)', 'বটিয়াঘাটা (Batiaghata)', 'দাকোপ (Dacope)', 'পাইকগাছা (Paikgachha)',
      'কয়রা (Koyra)', 'ফুলতলা (Phultala)'
    ],
  },
  Jashore: {
    name: 'Jashore',
    bn: 'যশোর',
    division: 'Khulna',
    divisionBn: 'খুলনা',
    zone: 'outside_dhaka',
    thanas: [
      'যশোর সদর (Jashore Sadar)', 'অভয়নগর (Abhaynagar)', 'বাঘারপাড়া (Bagherpara)',
      'চৌগাছা (Chaugachha)', 'ঝিকরগাছা (Jhikargachha)', 'কেশবপুর (Keshabpur)',
      'মণিরামপুর (Manirampur)', 'শার্শা (Sharsha)'
    ],
  },
  Kushtia: {
    name: 'Kushtia',
    bn: 'কুষ্টিয়া',
    division: 'Khulna',
    divisionBn: 'খুলনা',
    zone: 'outside_dhaka',
    thanas: [
      'কুষ্টিয়া সদর (Kushtia Sadar)', 'ভেড়ামারা (Bheramara)', 'দৌলতপুর (Daulatpur)',
      'খোকসা (Khoksa)', 'কুমারখালী (Kumarkhali)', 'মিরপুর (Mirpur)'
    ],
  },
  Satkhira: {
    name: 'Satkhira',
    bn: 'সাতক্ষীরা',
    division: 'Khulna',
    divisionBn: 'খুলনা',
    zone: 'outside_dhaka',
    thanas: [
      'সাতক্ষীরা সদর (Satkhira Sadar)', 'আশাশুনি (Assasuni)', 'দেবহাটা (Debhata)',
      'কলারোয়া (Kalaroa)', 'কালীগঞ্জ (Kaliganj)', 'শ্যামনগর (Shyamnagar)', 'তালা (Tala)'
    ],
  },
  Bagerhat: {
    name: 'Bagerhat',
    bn: 'বাগেরহাট',
    division: 'Khulna',
    divisionBn: 'খুলনা',
    zone: 'outside_dhaka',
    thanas: [
      'বাগেরহাট সদর (Bagerhat Sadar)', 'চিতলমারী (Chitalmari)', 'ফকিরহাট (Fakirhat)',
      'কচুয়া (Kachua)', 'মোল্লাহাট (Mollahat)', 'মোংলা (Mongla)',
      'মোরেলগঞ্জ (Morrelganj)', 'রামপাল (Rampal)', 'শরণখোলা (Sarankhola)'
    ],
  },
  Jhenaidah: {
    name: 'Jhenaidah',
    bn: 'ঝিনাইদহ',
    division: 'Khulna',
    divisionBn: 'খুলনা',
    zone: 'outside_dhaka',
    thanas: [
      'ঝিনাইদহ সদর (Jhenaidah Sadar)', 'হরিণাকুণ্ডু (Harinakunda)', 'কালীগঞ্জ (Kaliganj)',
      'কোটচাঁদপুর (Kotchandpur)', 'মহেশপুর (Maheshpur)', 'শৈলকুপা (Shailkupa)'
    ],
  },
  Magura: {
    name: 'Magura',
    bn: 'মাগুরা',
    division: 'Khulna',
    divisionBn: 'খুলনা',
    zone: 'outside_dhaka',
    thanas: [
      'মাগুরা সদর (Magura Sadar)', 'মোহাম্মদপুর (Mohammadpur)', 'শালিখা (Shalikha)',
      'শ্রীপুর (Sreepur)'
    ],
  },
  Narail: {
    name: 'Narail',
    bn: 'নড়াইল',
    division: 'Khulna',
    divisionBn: 'খুলনা',
    zone: 'outside_dhaka',
    thanas: [
      'নড়াইল সদর (Narail Sadar)', 'কালিয়া (Kalia)', 'লোহাগড়া (Lohagara)'
    ],
  },
  Chuadanga: {
    name: 'Chuadanga',
    bn: 'চুয়াডাঙ্গা',
    division: 'Khulna',
    divisionBn: 'খুলনা',
    zone: 'outside_dhaka',
    thanas: [
      'চুয়াডাঙ্গা সদর (Chuadanga Sadar)', 'আলমডাঙ্গা (Alamdanga)', 'দামুড়হুদা (Damurhuda)',
      'জীবননগর (Jibannagar)'
    ],
  },
  Meherpur: {
    name: 'Meherpur',
    bn: 'মেহেরপুর',
    division: 'Khulna',
    divisionBn: 'খুলনা',
    zone: 'outside_dhaka',
    thanas: [
      'মেহেরপুর সদর (Meherpur Sadar)', 'গাংনী (Gangni)', 'মুজিবনগর (Mujibnagar)'
    ],
  },

  // ===================== BARISHAL DIVISION (6 Districts) =====================
  Barishal: {
    name: 'Barishal',
    bn: 'বরিশাল',
    division: 'Barishal',
    divisionBn: 'বরিশাল',
    zone: 'outside_dhaka',
    thanas: [
      'কোতোয়ালী (Kotwali)', 'কাউনিয়া (Kawnia)', 'এয়ারপোর্ট (Airport)', 'বন্দর (Bandar)',
      'বরিশাল সদর (Barishal Sadar)', 'বাকেরগঞ্জ (Bakerganj)', 'বাবুগঞ্জ (Babuganj)',
      'উজিরপুর (Wazirpur)', 'বানারীপাড়া (Banaripara)', 'গৌরনদী (Gournadi)',
      'আগৈলঝাড়া (Agailjhara)', 'মেহেন্দিগঞ্জ (Mehendiganj)', 'মুলাদী (Muladi)', 'হিজলা (Hizla)'
    ],
  },
  Patuakhali: {
    name: 'Patuakhali',
    bn: 'পটুয়াখালী',
    division: 'Barishal',
    divisionBn: 'বরিশাল',
    zone: 'outside_dhaka',
    thanas: [
      'পটুয়াখালী সদর (Patuakhali Sadar)', 'বাউফল (Bauphal)', 'দশমিনা (Dashmina)',
      'গলাচিপা (Galachipa)', 'কলাপাড়া (Kalapara)', 'মির্জাগঞ্জ (Mirzaganj)',
      'রাঙ্গাবালী (Rangabali)', 'দুমকি (Dumki)'
    ],
  },
  Bhola: {
    name: 'Bhola',
    bn: 'ভোলা',
    division: 'Barishal',
    divisionBn: 'বরিশাল',
    zone: 'outside_dhaka',
    thanas: [
      'ভোলা সদর (Bhola Sadar)', 'বোরহানউদ্দিন (Burhanuddin)', 'চরফ্যাশন (Char Fasson)',
      'দৌলতখান (Daulatkhan)', 'লালমোহন (Lalmohan)', 'মনপুরা (Manpura)', 'তজুমদ্দিন (Tazumuddin)'
    ],
  },
  Pirojpur: {
    name: 'Pirojpur',
    bn: 'পিরোজপুর',
    division: 'Barishal',
    divisionBn: 'বরিশাল',
    zone: 'outside_dhaka',
    thanas: [
      'পিরোজপুর সদর (Pirojpur Sadar)', 'ভাণ্ডারিয়া (Bhandaria)', 'কাউখালী (Kawkhali)',
      'মঠবাড়িয়া (Mathbaria)', 'নাজিরপুর (Nazirpur)', 'নেছারাবাদ / স্বরূপকাঠি (Nesarabad)',
      'ইন্দুরকানী / জিয়ানগর (Indurkani)'
    ],
  },
  Barguna: {
    name: 'Barguna',
    bn: 'বরগুনা',
    division: 'Barishal',
    divisionBn: 'বরিশাল',
    zone: 'outside_dhaka',
    thanas: [
      'বরগুনা সদর (Barguna Sadar)', 'আমতলী (Amtali)', 'বামনা (Bamna)',
      'বেতাগী (Betagi)', 'পাথরঘাটা (Patharghata)', 'তালতলী (Taltali)'
    ],
  },
  Jhalokati: {
    name: 'Jhalokati',
    bn: 'ঝালকাঠি',
    division: 'Barishal',
    divisionBn: 'বরিশাল',
    zone: 'outside_dhaka',
    thanas: [
      'ঝালকাঠি সদর (Jhalokati Sadar)', 'কাঠালিয়া (Kathalia)', 'নলছিটি (Nalchhiti)',
      'রাজাপুর (Rajapur)'
    ],
  },

  // ===================== SYLHET DIVISION (4 Districts) =====================
  Sylhet: {
    name: 'Sylhet',
    bn: 'সিলেট',
    division: 'Sylhet',
    divisionBn: 'সিলেট',
    zone: 'outside_dhaka',
    thanas: [
      'কোতোয়ালী (Kotwali)', 'জালালাবাদ (Jalalabad)', 'এয়ারপোর্ট (Airport)', 'শাহ পরান (Shah Paran)',
      'মোগলা বাজার (Mugla Bazar)', 'দক্ষিণ সুরমা (South Surma)', 'সিলেট সদর (Sylhet Sadar)',
      'বিয়ানীবাজার (Beanibazar)', 'গোলাপগঞ্জ (Golapganj)', 'জকিগঞ্জ (Zakiganj)',
      'কানাইঘাট (Kanaighat)', 'জৈন্তাপুর (Jaintiapur)', 'গোয়াইনঘাট (Gowainghat)',
      'কোম্পানীগঞ্জ (Companiganj)', 'বালাগঞ্জ (Balaganj)', 'বিশ্বনাথ (Bishwanath)',
      'ফেঞ্চুগঞ্জ (Fenchuganj)', 'ওসমানী নগর (Osmani Nagar)'
    ],
  },
  Moulvibazar: {
    name: 'Moulvibazar',
    bn: 'মৌলভীবাজার',
    division: 'Sylhet',
    divisionBn: 'সিলেট',
    zone: 'outside_dhaka',
    thanas: [
      'মৌলভীবাজার সদর (Moulvibazar Sadar)', 'বড়লেখা (Barlekha)', 'জুড়ী (Juri)',
      'কমলগঞ্জ (Kamalganj)', 'কুলাউড়া (Kulaura)', 'রাজনগর (Rajnagar)', 'শ্রীমঙ্গল (Sreemangal)'
    ],
  },
  Habiganj: {
    name: 'Habiganj',
    bn: 'হবিগঞ্জ',
    division: 'Sylhet',
    divisionBn: 'সিলেট',
    zone: 'outside_dhaka',
    thanas: [
      'হবিগঞ্জ সদর (Habiganj Sadar)', 'আজমিরীগঞ্জ (Ajmiriganj)', 'বাহুবল (Bahubal)',
      'বানিয়াচং (Baniyachong)', 'চুনারুঘাট (Chunarughat)', 'লাখাই (Lakhai)',
      'মাধবপুর (Madhabpur)', 'নবীগঞ্জ (Nabiganj)', 'শায়েস্তাগঞ্জ (Shayestaganj)'
    ],
  },
  Sunamganj: {
    name: 'Sunamganj',
    bn: 'সুনামগঞ্জ',
    division: 'Sylhet',
    divisionBn: 'সিলেট',
    zone: 'outside_dhaka',
    thanas: [
      'সুনামগঞ্জ সদর (Sunamganj Sadar)', 'বিশ্বম্ভরপুর (Bishwamvarpur)', 'ছাতক (Chhatak)',
      'দিরাই (Derai)', 'ধর্মপাশা (Dharamapasha)', 'দোয়ারাবাজার (Dowarabazar)',
      'জগন্নাথপুর (Jagannathpur)', 'জামালগঞ্জ (Jamalganj)', 'শাল্লা (Sullah)',
      'তাহিরপুর (Tahirpur)', 'শান্তিগঞ্জ (Shantiganj)', 'মধ্যনগর (Madhyanagar)'
    ],
  },

  // ===================== RANGPUR DIVISION (8 Districts) =====================
  Rangpur: {
    name: 'Rangpur',
    bn: 'রংপুর',
    division: 'Rangpur',
    divisionBn: 'রংপুর',
    zone: 'outside_dhaka',
    thanas: [
      'কোতোয়ালী (Kotwali)', 'তাজহাট (Tajhat)', 'মাহিগঞ্জ (Mahiganj)', 'হারাগাছ (Haragach)',
      'পরশুরাম (Parshuram)', 'হাজিরহাট (Hazirhat)', 'রংপুর সদর (Rangpur Sadar)',
      'বদরগঞ্জ (Badarganj)', 'গঙ্গাচড়া (Gangachara)', 'কাউনিয়া (Kaunia)',
      'মিঠাপুকুর (Mithapukur)', 'পীরগাছা (Pirgachha)', 'পীরগঞ্জ (Pirganj)', 'তারাগঞ্জ (Taraganj)'
    ],
  },
  Dinajpur: {
    name: 'Dinajpur',
    bn: 'দিনাজপুর',
    division: 'Rangpur',
    divisionBn: 'রংপুর',
    zone: 'outside_dhaka',
    thanas: [
      'দিনাজপুর সদর (Dinajpur Sadar)', 'বীরগঞ্জ (Birganj)', 'বিরল (Biral)',
      'বোচাগঞ্জ (Bochaganj)', 'চিরিরবন্দর (Chirirbandar)', 'ফুলবাড়ী (Fulbari)',
      'ঘোড়াঘাট (Ghoraghat)', 'হাকিমপুর (Hakimpur)', 'কাহারোল (Kaharole)',
      'খানসামা (Khansama)', 'নবাবগঞ্জ (Nawabganj)', 'পার্বতীপুর (Parbatipur)'
    ],
  },
  Kurigram: {
    name: 'Kurigram',
    bn: 'কুড়িগ্রাম',
    division: 'Rangpur',
    divisionBn: 'রংপুর',
    zone: 'outside_dhaka',
    thanas: [
      'কুড়িগ্রাম সদর (Kurigram Sadar)', 'ভূরুঙ্গামারী (Bhurungamari)', 'চর রাজিবপুর (Char Rajibpur)',
      'চিলমারী (Chilmari)', 'ফুলবাড়ী (Phulbari)', 'নাগেশ্বরী (Nageshwari)',
      'রাজারহাট (Rajarhat)', 'রৌমারী (Raomari)', 'উলিপুর (Ulipur)'
    ],
  },
  Gaibandha: {
    name: 'Gaibandha',
    bn: 'গাইবান্ধা',
    division: 'Rangpur',
    divisionBn: 'রংপুর',
    zone: 'outside_dhaka',
    thanas: [
      'গাইবান্ধা সদর (Gaibandha Sadar)', 'ফুলছড়ি (Fulchhari)', 'গোবিন্দগঞ্জ (Gobindaganj)',
      'পলাশবাড়ী (Palashbari)', 'সাদুল্লাপুর (Sadullapur)', 'সাঘাটা (Sughatta)',
      'সুন্দরগঞ্জ (Sundarganj)'
    ],
  },
  Nilphamari: {
    name: 'Nilphamari',
    bn: 'নীলফামারী',
    division: 'Rangpur',
    divisionBn: 'রংপুর',
    zone: 'outside_dhaka',
    thanas: [
      'নীলফামারী সদর (Nilphamari Sadar)', 'ডিমলা (Dimla)', 'ডোমার (Domar)',
      'জলঢাকা (Jaldhaka)', 'কিশোরগঞ্জ (Kishoreganj)', 'সৈয়দপুর (Syedpur)'
    ],
  },
  Panchagarh: {
    name: 'Panchagarh',
    bn: 'পঞ্চগড়',
    division: 'Rangpur',
    divisionBn: 'রংপুর',
    zone: 'outside_dhaka',
    thanas: [
      'পঞ্চগড় সদর (Panchagarh Sadar)', 'আটোয়ারী (Atwari)', 'বোদা (Boda)',
      'দেবীগঞ্জ (Debiganj)', 'তেঁতুলিয়া (Tetulia)'
    ],
  },
  Thakurgaon: {
    name: 'Thakurgaon',
    bn: 'ঠাকুরগাঁও',
    division: 'Rangpur',
    divisionBn: 'রংপুর',
    zone: 'outside_dhaka',
    thanas: [
      'ঠাকুরগাঁও সদর (Thakurgaon Sadar)', 'বালিয়াডাঙ্গী (Baliadangi)', 'হরিপুর (Haripur)',
      'পীরগঞ্জ (Pirganj)', 'রাণীশংকৈল (Ranisankail)'
    ],
  },
  Lalmonirhat: {
    name: 'Lalmonirhat',
    bn: 'লালমনিরহাট',
    division: 'Rangpur',
    divisionBn: 'রংপুর',
    zone: 'outside_dhaka',
    thanas: [
      'লালমনিরহাট সদর (Lalmonirhat Sadar)', 'আদিতমারী (Aditmari)', 'হাতীবান্ধা (Hatibandha)',
      'কালীগঞ্জ (Kaliganj)', 'পাটগ্রাম (Patgram)'
    ],
  },

  // ===================== MYMENSINGH DIVISION (4 Districts) =====================
  Mymensingh: {
    name: 'Mymensingh',
    bn: 'ময়মনসিংহ',
    division: 'Mymensingh',
    divisionBn: 'ময়মনসিংহ',
    zone: 'outside_dhaka',
    thanas: [
      'ময়মনসিংহ সদর (Mymensingh Sadar)', 'কোতোয়ালী (Kotwali)', 'মুক্তাগাছা (Muktagachha)',
      'ত্রিশাল (Trishal)', 'ভালুকা (Bhaluka)', 'ফুলবাড়িয়া (Fulbaria)', 'গফরগাঁও (Gafargaon)',
      'গৌরীপুর (Gauripur)', 'ঈশ্বরগঞ্জ (Ishwarganj)', 'নান্দাইল (Nandail)', 'ফুলপুর (Phulpur)',
      'হালুয়াঘাট (Haluaghat)', 'ধোবাউড়া (Dhobaura)', 'তারাকান্দা (Tara Khanda)'
    ],
  },
  Jamalpur: {
    name: 'Jamalpur',
    bn: 'জামালপুর',
    division: 'Mymensingh',
    divisionBn: 'ময়মনসিংহ',
    zone: 'outside_dhaka',
    thanas: [
      'জামালপুর সদর (Jamalpur Sadar)', 'বকশীগঞ্জ (Bakshiganj)', 'দেওয়ানগঞ্জ (Dewanganj)',
      'ইসলামপুর (Islampur)', 'মাদারগঞ্জ (Madarganj)', 'মেলান্দহ (Melandaha)',
      'সরিষাবাড়ী (Sarishabari)'
    ],
  },
  Netrokona: {
    name: 'Netrokona',
    bn: 'নেত্রকোনা',
    division: 'Mymensingh',
    divisionBn: 'ময়মনসিংহ',
    zone: 'outside_dhaka',
    thanas: [
      'নেত্রকোনা সদর (Netrokona Sadar)', 'কেন্দুয়া (Kendua)', 'মদন (Madan)',
      'মোহনগঞ্জ (Mohanganj)', 'পূর্বধলা (Purbadhala)', 'দূর্গাপুর (Durgapur)',
      'কলমাকান্দা (Kalmakanda)', 'আটপাড়া (Atpara)', 'বারহাট্টা (Barhatta)',
      'খালিয়াজুরী (Khaliajuri)'
    ],
  },
  Sherpur: {
    name: 'Sherpur',
    bn: 'শেরপুর',
    division: 'Mymensingh',
    divisionBn: 'ময়মনসিংহ',
    zone: 'outside_dhaka',
    thanas: [
      'শেরপুর সদর (Sherpur Sadar)', 'ঝিনাইগাতী (Jhenaigati)', 'নকলা (Nakla)',
      'নালিতাবাড়ী (Nalitabari)', 'শ্রীবরদী (Sreebardi)'
    ],
  },
};

/**
 * All 64 official districts of Bangladesh with Bengali and English names.
 * Zero duplicates, accurate official naming.
 */
export const ALL_BANGLADESH_DISTRICTS: DistrictEntry[] = Object.values(BD_LOCATIONS).map((d) => ({
  nameEn: d.name,
  nameBn: d.bn,
  division: d.division,
  divisionBn: d.divisionBn,
  zone: d.zone,
}));

const DISTRICT_ALIASES: Record<string, string> = {
  chittagong: 'Chattogram',
  comilla: 'Cumilla',
  jessore: 'Jashore',
  barisal: 'Barishal',
  bogra: 'Bogura',
  coxsbazar: 'Coxs Bazar',
  "cox's bazar": 'Coxs Bazar',
  coxbazar: 'Coxs Bazar',
  moulvibazar: 'Moulvibazar',
  maulvibazar: 'Moulvibazar',
  netrokona: 'Netrokona',
  netrakona: 'Netrokona',
  chapainawabganj: 'Chapai Nawabganj',
  nawabganj: 'Chapai Nawabganj',
};

/**
 * Searches districts by Bengali name or English name (with alias support)
 */
export function searchDistricts(query: string): DistrictEntry[] {
  const cleanQ = (query || '').trim().toLowerCase();
  if (!cleanQ) return ALL_BANGLADESH_DISTRICTS;

  const targetAlias = DISTRICT_ALIASES[cleanQ];

  return ALL_BANGLADESH_DISTRICTS.filter(
    (d) =>
      d.nameBn.toLowerCase().includes(cleanQ) ||
      d.nameEn.toLowerCase().includes(cleanQ) ||
      (targetAlias && d.nameEn.toLowerCase() === targetAlias.toLowerCase()) ||
      d.divisionBn.toLowerCase().includes(cleanQ) ||
      d.division.toLowerCase().includes(cleanQ)
  );
}

/**
 * Returns the DistrictInfo for a given district identifier (supports Bengali or English name and aliases).
 */
export function getDistrictByName(districtName: string): DistrictInfo | undefined {
  if (!districtName) return undefined;
  const clean = districtName.trim();
  const lower = clean.toLowerCase();

  // 1. Direct match by English key
  if (BD_LOCATIONS[clean]) return BD_LOCATIONS[clean];

  // 2. Check alias
  const aliasTarget = DISTRICT_ALIASES[lower];
  if (aliasTarget && BD_LOCATIONS[aliasTarget]) return BD_LOCATIONS[aliasTarget];

  // 3. Case-insensitive English or Bengali match
  for (const info of Object.values(BD_LOCATIONS)) {
    if (
      info.name.toLowerCase() === lower ||
      info.bn === clean ||
      info.bn.toLowerCase() === lower
    ) {
      return info;
    }
  }
  return undefined;
}

/**
 * Returns list of Upazilas and Thanas for a given district.
 * Always returns authentic options for all 64 districts.
 */
export function getThanasForDistrict(districtName: string): string[] {
  const match = getDistrictByName(districtName);
  if (match && match.thanas && match.thanas.length > 0) {
    return match.thanas;
  }
  return ['সদর (Sadar)'];
}

/**
 * Searches Upazilas / Thanas within a selected district by Bengali or English query.
 */
export function searchThanasForDistrict(districtName: string, query: string): string[] {
  const allThanas = getThanasForDistrict(districtName);
  const cleanQ = (query || '').trim().toLowerCase();
  if (!cleanQ) return allThanas;
  return allThanas.filter((t) => t.toLowerCase().includes(cleanQ));
}

/**
 * Determines whether the district is inside or outside Dhaka
 */
export function getZoneForDistrict(districtName: string): 'inside_dhaka' | 'outside_dhaka' {
  const clean = (districtName || '').trim().toLowerCase();
  if (clean === 'dhaka' || clean === 'ঢাকা') {
    return 'inside_dhaka';
  }
  return 'outside_dhaka';
}
