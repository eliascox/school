/**
 * ================================================================
 * RELIGION UTILITY — Central Religion Detection & Subject Logic
 * ================================================================
 * এই ফাইলে ধর্ম সংক্রান্ত সকল লজিক কেন্দ্রীভূত করা হয়েছে।
 *
/**
 * নিয়ম:
 *  - মুসলিম শিক্ষার্থী → বিষয়: "ইসলাম ধর্ম ও নৈতিক শিক্ষা" (কোড 111)
 *  - হিন্দু শিক্ষার্থী  → বিষয়: "হিন্দু ধর্ম ও নৈতিক শিক্ষা" (কোড 112)
 *  - নম্বর এন্ট্রিতে শুধু নিজ ধর্মের শিক্ষার্থী দেখাবে
 *  - মার্কশীটে শিক্ষার্থীর নিজ ধর্ম অনুযায়ী বিষয় ও নম্বর সিঙ্ক হবে
 *  - টেবুলেশনে একটি "ধর্ম" কলামে সকল ধর্মের নম্বর বসবে
 */

export const MUSLIM_RELIGION_SUBJECT_NAME = 'ইসলাম ধর্ম ও নৈতিক শিক্ষা';
export const HINDU_RELIGION_SUBJECT_NAME = 'হিন্দু ধর্ম ও নৈতিক শিক্ষা';
export const BUDDHIST_RELIGION_SUBJECT_NAME = 'বৌদ্ধ ধর্ম ও নৈতিক শিক্ষা';
export const CHRISTIAN_RELIGION_SUBJECT_NAME = 'খ্রিষ্ট ধর্ম ও নৈতিক শিক্ষা';
export const GENERIC_RELIGION_SUBJECT_NAME = 'ধর্ম ও নৈতিক শিক্ষা';

/** একজন শিক্ষার্থী হিন্দু কিনা নির্ধারণ করে */
export function isHinduStudent(student: {
  religion?: string;
  religionBn?: string;
  name?: string;
  fatherName?: string;
  motherName?: string;
  guardian?: string;
  [key: string]: any;
}): boolean {
  // ১. সরাসরি religion field চেক
  const rel = (student.religion || student.religionBn || '').toString().toLowerCase().trim();

  if (
    rel.includes('hindu') ||
    rel.includes('হিন্দু') ||
    rel.includes('sanatan') ||
    rel.includes('সনাতন') ||
    rel.includes('hinduism')
  ) {
    return true;
  }

  // যদি স্পষ্টভাবে মুসলিম হয়, তাহলে হিন্দু নয়
  if (
    rel.includes('islam') ||
    rel.includes('ইসলাম') ||
    rel.includes('muslim') ||
    rel.includes('মুসলিম')
  ) {
    return false;
  }

  // ২. নাম থেকে অনুমান (শুধু তখনই যখন religion field খালি)
  // গুরুত্বপূর্ণ: substring match নয়, শুধুমাত্র পূর্ণ শব্দ (exact word token) ম্যাচ করতে হবে —
  // নতুবা "হোসেন" ('সেন'), "রায়হান" ('রায়'), "দেওয়ান" ('দে'), "সাহাবুদ্দিন" ('সাহা') ভুলক্রমে হিন্দু ধরা পড়বে!
  if (!rel) {
    const fullText = [
      student.name || '',
      student.fatherName || '',
      student.motherName || '',
      student.guardian || '',
    ]
      .join(' ')
      .toLowerCase();

    const tokens = fullText
      .split(/[\s,.;:()\-_/]+/)
      .map((t) => t.trim())
      .filter(Boolean);

    const muslimNameIndicators = new Set([
      'মোঃ', 'মো:', 'মোহাম্মদ', 'মুহাম্মদ', 'ইসলাম', 'হোসেন', 'হোসাইন', 'রহমান',
      'আহমেদ', 'আহমদ', 'আহম্মদ', 'উদ্দিন', 'উদ্দীন', 'আক্তার', 'আখতার', 'বেগম',
      'খাতুন', 'আলী', 'আলি', 'হক', 'মিয়া', 'মিয়া', 'শেখ', 'সুলতান', 'সুলতানা',
      'মাহমুদ', 'মাহমুদা', 'রায়হান', 'রায়হান', 'ফারুক', 'কামাল', 'জামাল', 'সালাম',
      'করিম', 'রহিম', 'মোল্লা', 'কাজী', 'খন্দকার', 'তালুকদার', 'দেওয়ান', 'দেওয়ান',
    ]);
    if (tokens.some((t) => muslimNameIndicators.has(t))) {
      return false;
    }

    const hinduSurnames = new Set([
      'সেন', 'দাস', 'দাশ', 'বনিক', 'বণিক', 'দত্ত', 'দে', 'রায়', 'রায়',
      'পাল', 'চক্রবর্তী', 'শীল', 'বর্মণ', 'বর্মন', 'মহাজন', 'মন্ডল', 'মণ্ডল', 'ভট্টাচার্য',
      'অধিকারী', 'নাথ', 'হালদার', 'ঘোষ', 'মজুমদার', 'দেবনাথ', 'সাহা', 'দেব', 'দেবী',
      'জয়দেব', 'প্রদীপ', 'রানী', 'রাণী', 'সুচরিতা', 'বিপ্লব', 'শর্মা', 'বর্মা', 'গুপ্ত',
      'ত্রিপুরা', 'মারমা', 'চাকমা', 'তঞ্চঙ্গ্যা', 'বড়ুয়া', 'বড়ুয়া',
    ]);

    return tokens.some((tok) => hinduSurnames.has(tok));
  }

  return false;
}

/** একজন শিক্ষার্থীর ধর্ম রিটার্ন করে */
export type ReligionType = 'Muslim' | 'Hindu' | 'Christian' | 'Buddhist' | 'Other';

export function getStudentReligion(student: any): ReligionType {
  const rel = (student.religion || student.religionBn || '').toString().toLowerCase().trim();

  if (rel.includes('christian') || rel.includes('খ্রিস্টান')) return 'Christian';
  if (rel.includes('buddhist') || rel.includes('বৌদ্ধ')) return 'Buddhist';
  if (isHinduStudent(student)) return 'Hindu';
  return 'Muslim'; // default
}

/** একটি বিষয় ধর্মভিত্তিক কিনা এবং কোন ধর্মের সেটি চেক করে */
export type SubjectReligionType = 'Muslim' | 'Hindu' | 'Christian' | 'Buddhist' | null;

export function getSubjectReligion(subjectName: string): SubjectReligionType {
  const lower = subjectName.toLowerCase();
  if (
    lower.includes('ইসলাম') ||
    lower.includes('islam') ||
    lower.includes('মুসলিম')
  ) return 'Muslim';

  if (
    lower.includes('হিন্দু') ||
    lower.includes('hindu') ||
    lower.includes('সনাতন')
  ) return 'Hindu';

  if (lower.includes('খ্রিস্ট') || lower.includes('খ্রিষ্ট') || lower.includes('christian')) return 'Christian';
  if (lower.includes('বৌদ্ধ') || lower.includes('buddhist')) return 'Buddhist';

  return null; // ধর্মনিরপেক্ষ বিষয়
}

/**
 * একটি বিষয়ের জন্য কোন শিক্ষার্থী দেখাবে সেটি ফিল্টার করে।
 * - ইসলাম বিষয় → শুধু মুসলিম
 * - হিন্দু বিষয় → শুধু হিন্দু
 * - অন্যান্য → সবাই
 */
export function filterStudentsBySubjectReligion<T extends Record<string, any>>(
  students: T[],
  subjectName: string
): T[] {
  const subRel = getSubjectReligion(subjectName);
  if (!subRel) return students; // ধর্মনিরপেক্ষ বিষয় — সবাইকে দেখাও

  return students.filter((s) => {
    const studentRel = getStudentReligion(s);
    return studentRel === subRel;
  });
}

export function getReligionSubjectDisplayName(studentReligion: ReligionType): string {
  if (studentReligion === 'Hindu') return HINDU_RELIGION_SUBJECT_NAME;
  if (studentReligion === 'Buddhist') return BUDDHIST_RELIGION_SUBJECT_NAME;
  if (studentReligion === 'Christian') return CHRISTIAN_RELIGION_SUBJECT_NAME;
  if (studentReligion === 'Muslim') return MUSLIM_RELIGION_SUBJECT_NAME;
  return GENERIC_RELIGION_SUBJECT_NAME;
}

export function getReligionSubjectCode(studentReligion: ReligionType): string {
  if (studentReligion === 'Hindu') return '112';
  if (studentReligion === 'Buddhist') return '113';
  if (studentReligion === 'Christian') return '114';
  return '111';
}

/**
 * টেবুলেশন, মার্কশীট ও বাল্ক এন্ট্রিতে ধর্মবিষয়ক নম্বর লোড/সেভ করার জন্য
 * STRICTLY নিজ ধর্মের subject code ও alias রিটার্ন করে — যাতে এক ধর্মের নম্বর
 * সেভ করলে অন্য ধর্মের নম্বর (যেমন 111 বনাম 112) কখনো মুছে না যায়।
 */
export function getReligionSubjectKeys(studentReligion: ReligionType): {
  codes: string[];
  names: string[];
} {
  if (studentReligion === 'Hindu') {
    return {
      codes: ['112', 'REL-112'],
      names: [
        HINDU_RELIGION_SUBJECT_NAME,
        'হিন্দুধর্ম ও নৈতিক শিক্ষা',
        'হিন্দু ধর্ম',
        'হিন্দুধর্ম',
        'সনাতন ধর্ম',
        'Hindu Religion & Moral Education',
        'Hinduism & Moral Education',
      ],
    };
  }

  if (studentReligion === 'Christian') {
    return {
      codes: ['114', 'REL-114'],
      names: [
        CHRISTIAN_RELIGION_SUBJECT_NAME,
        'খ্রিষ্টধর্ম ও নৈতিক শিক্ষা',
        'খ্রিস্টান ধর্ম ও নৈতিক শিক্ষা',
        'খ্রিস্টান ধর্ম',
        'Christian Religion & Moral Education',
      ],
    };
  }

  if (studentReligion === 'Buddhist') {
    return {
      codes: ['113', 'REL-113'],
      names: [
        BUDDHIST_RELIGION_SUBJECT_NAME,
        'বৌদ্ধধর্ম ও নৈতিক শিক্ষা',
        'বৌদ্ধ ধর্ম',
        'Buddhist Religion & Moral Education',
      ],
    };
  }

  // Muslim (default)
  return {
    codes: ['111', 'REL-111', 'REL-610', 'REL-710', 'REL-810'],
    names: [
      MUSLIM_RELIGION_SUBJECT_NAME,
      'ইসলাম ও নৈতিক শিক্ষা',
      'ইসলাম শিক্ষা',
      'ইসলামিক শিক্ষা',
      'Islam & Moral Education',
      GENERIC_RELIGION_SUBJECT_NAME,
      'ধর্ম',
    ],
  };
}

/** বিষয়ের নামে বা কোডে ধর্মীয় বিষয় কিনা তা নিখুঁতভাবে চেক করে */
export function isReligionSubject(subjectName: string): boolean {
  if (!subjectName) return false;
  const lower = subjectName.toLowerCase();
  if (
    lower.includes('ধর্ম') ||
    lower.includes('rel') ||
    lower.includes('ইসলাম') ||
    lower.includes('islam') ||
    lower.includes('মুসলিম') ||
    lower.includes('হিন্দু') ||
    lower.includes('hindu') ||
    lower.includes('সনাতন') ||
    lower.includes('খ্রিস্ট') ||
    lower.includes('খ্রিষ্ট') ||
    lower.includes('christian') ||
    lower.includes('বৌদ্ধ') ||
    lower.includes('buddhist') ||
    /\b(111|112|113|114)\b/.test(lower)
  ) {
    return true;
  }
  return getSubjectReligion(subjectName) !== null;
}
