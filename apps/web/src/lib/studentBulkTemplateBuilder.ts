import {
  DynamicClassSubject,
  getActiveCurriculumSubjects,
  isExclusiveClass9To10Subject,
} from '@/lib/curriculumUtils';
import {
  getConfiguredGroupsForGrade,
  getConfiguredSectionsForGrade,
} from '@/lib/academicSetupSync';

export type BulkTemplateGradeKey = '6th' | '7th' | '8th' | '9th' | '10th';

export interface BulkFieldGuideRow {
  field: string;
  bnName: string;
  required: string;
  sampleEn: string;
  sampleBn: string;
  desc: string;
}

export interface BulkTemplateGradeMeta {
  gradeKey: BulkTemplateGradeKey;
  gradeNumber: number;
  labelBn: string;
  labelEn: string;
  shortBn: string;
  fileTag: string;
  isSecondaryStream: boolean;
  studentSheetNameBn: string;
  studentSheetNameEn: string;
  curriculumSheetNameBn: string;
  curriculumSheetNameEn: string;
  guideSheetNameBn: string;
  guideSheetNameEn: string;
  birthYear: number;
}

const GRADE_META_MAP: Record<BulkTemplateGradeKey, BulkTemplateGradeMeta> = {
  '6th': {
    gradeKey: '6th',
    gradeNumber: 6,
    labelBn: '৬ষ্ঠ শ্রেণি',
    labelEn: 'Class 6',
    shortBn: '৬ষ্ঠ',
    fileTag: 'Class_6',
    isSecondaryStream: false,
    studentSheetNameBn: '৬ষ্ঠ_শ্রেণি_শিক্ষার্থী',
    studentSheetNameEn: 'Class_6_Students',
    curriculumSheetNameBn: '৬ষ্ঠ_শ্রেণির_বিষয়সমূহ',
    curriculumSheetNameEn: 'Class_6_Subjects',
    guideSheetNameBn: 'ফিল্ড_নির্দেশিকা',
    guideSheetNameEn: 'Field_Guide',
    birthYear: 2014,
  },
  '7th': {
    gradeKey: '7th',
    gradeNumber: 7,
    labelBn: '৭ম শ্রেণি',
    labelEn: 'Class 7',
    shortBn: '৭ম',
    fileTag: 'Class_7',
    isSecondaryStream: false,
    studentSheetNameBn: '৭ম_শ্রেণি_শিক্ষার্থী',
    studentSheetNameEn: 'Class_7_Students',
    curriculumSheetNameBn: '৭ম_শ্রেণির_বিষয়সমূহ',
    curriculumSheetNameEn: 'Class_7_Subjects',
    guideSheetNameBn: 'ফিল্ড_নির্দেশিকা',
    guideSheetNameEn: 'Field_Guide',
    birthYear: 2013,
  },
  '8th': {
    gradeKey: '8th',
    gradeNumber: 8,
    labelBn: '৮ম শ্রেণি',
    labelEn: 'Class 8',
    shortBn: '৮ম',
    fileTag: 'Class_8',
    isSecondaryStream: false,
    studentSheetNameBn: '৮ম_শ্রেণি_শিক্ষার্থী',
    studentSheetNameEn: 'Class_8_Students',
    curriculumSheetNameBn: '৮ম_শ্রেণির_বিষয়সমূহ',
    curriculumSheetNameEn: 'Class_8_Subjects',
    guideSheetNameBn: 'ফিল্ড_নির্দেশিকা',
    guideSheetNameEn: 'Field_Guide',
    birthYear: 2012,
  },
  '9th': {
    gradeKey: '9th',
    gradeNumber: 9,
    labelBn: '৯ম শ্রেণি',
    labelEn: 'Class 9',
    shortBn: '৯ম',
    fileTag: 'Class_9',
    isSecondaryStream: true,
    studentSheetNameBn: '৯ম_শ্রেণি_শিক্ষার্থী',
    studentSheetNameEn: 'Class_9_Students',
    curriculumSheetNameBn: '৯ম_শ্রেণির_বিষয়সমূহ',
    curriculumSheetNameEn: 'Class_9_Subjects',
    guideSheetNameBn: 'ফিল্ড_নির্দেশিকা',
    guideSheetNameEn: 'Field_Guide',
    birthYear: 2011,
  },
  '10th': {
    gradeKey: '10th',
    gradeNumber: 10,
    labelBn: '১০ম শ্রেণি',
    labelEn: 'Class 10',
    shortBn: '১০ম',
    fileTag: 'Class_10',
    isSecondaryStream: true,
    studentSheetNameBn: '১০ম_শ্রেণি_শিক্ষার্থী',
    studentSheetNameEn: 'Class_10_Students',
    curriculumSheetNameBn: '১০ম_শ্রেণির_বিষয়সমূহ',
    curriculumSheetNameEn: 'Class_10_Subjects',
    guideSheetNameBn: 'ফিল্ড_নির্দেশিকা',
    guideSheetNameEn: 'Field_Guide',
    birthYear: 2010,
  },
};

export const BULK_TEMPLATE_GRADES: readonly BulkTemplateGradeMeta[] = [
  GRADE_META_MAP['6th'],
  GRADE_META_MAP['7th'],
  GRADE_META_MAP['8th'],
  GRADE_META_MAP['9th'],
  GRADE_META_MAP['10th'],
];

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'] as const;

function toBnDigits(input: string | number): string {
  return String(input).replace(/[0-9]/g, (d) => BN_DIGITS[Number(d)] ?? d);
}

export function getBulkTemplateMetadata(grade: BulkTemplateGradeKey): BulkTemplateGradeMeta {
  return GRADE_META_MAP[grade] || GRADE_META_MAP['6th'];
}

export function isClass9or10GradeKey(grade: string): boolean {
  return grade === '9th' || grade === '10th';
}

function cleanSubjectLabelBn(subject: Pick<DynamicClassSubject, 'name' | 'nameBn'>): string {
  const raw = String(subject.nameBn || subject.name || '').trim();
  const stripped = raw.replace(/\s*\([A-Za-z0-9\s.&/-]+\)\s*$/, '').trim();
  return stripped || raw;
}

function cleanSubjectLabelEn(subject: Pick<DynamicClassSubject, 'name' | 'nameEn'>): string {
  const raw = String(subject.nameEn || subject.name || '').trim();
  return raw || 'Agriculture Studies';
}

/**
 * Resolves valid 4th / optional subjects for the selected class directly from
 * the active curriculum, guaranteeing zero Class 9–10 subject leakage into Classes 6–8.
 */
export function getValidOptionalSubjectsForGrade(
  grade: BulkTemplateGradeKey,
  groupBn = 'সাধারণ',
): Array<{ code: string; nameBn: string; nameEn: string }> {
  const subjects = getActiveCurriculumSubjects(grade, groupBn);
  const isJunior = !isClass9or10GradeKey(grade);

  const optionalItems = subjects.filter((s) => {
    if (isJunior && isExclusiveClass9To10Subject(s)) return false;
    const cat = String(s.category || '').toLowerCase();
    return (
      cat.includes('৪র্থ') ||
      cat.includes('ঐচ্ছিক') ||
      cat.includes('optional') ||
      s.code === '134' ||
      s.code === '151' ||
      (!isJunior && s.code === '126')
    );
  });

  if (optionalItems.length > 0) {
    const seen = new Set<string>();
    return optionalItems
      .map((s) => ({
        code: s.code,
        nameBn: cleanSubjectLabelBn(s),
        nameEn: cleanSubjectLabelEn(s),
      }))
      .filter((item) => {
        if (seen.has(item.nameBn)) return false;
        seen.add(item.nameBn);
        return true;
      });
  }

  if (isJunior) {
    return [{ code: '134', nameBn: 'কৃষি শিক্ষা', nameEn: 'Agriculture Studies' }];
  }

  if (groupBn === 'বিজ্ঞান') {
    return [
      { code: '126', nameBn: 'উচ্চতর গণিত', nameEn: 'Higher Mathematics' },
      { code: '134', nameBn: 'কৃষি শিক্ষা', nameEn: 'Agriculture Studies' },
    ];
  }

  return [
    { code: '134', nameBn: 'কৃষি শিক্ষা', nameEn: 'Agriculture Studies' },
    { code: '151', nameBn: 'গার্হস্থ্য বিজ্ঞান', nameEn: 'Home Science' },
  ];
}

/**
 * Builds grade-accurate sample student rows for Excel (.xlsx) and CSV downloads.
 * - Classes 6–8: General curriculum, dynamic configured sections (`Section A`), Birth Reg No,
 *   grade-appropriate DOB, and Class 6–8 optional subject (`কৃষি শিক্ষা`). Zero 9–10 subjects,
 *   zero Science/Humanities/Business streams, zero SSC Registration / SSC Roll columns.
 * - Classes 9–10: Configured streams (`বিজ্ঞান`, `মানবিক`, `ব্যবসায় শিক্ষা`), valid 4th subjects,
 *   Board Registration No, and SSC Roll (for Class 10).
 */
export function buildBulkStudentSampleRows(
  grade: BulkTemplateGradeKey,
  lang: 'bn' | 'en',
  configuredSectionValues?: string[],
): Record<string, string>[] {
  const meta = getBulkTemplateMetadata(grade);
  const sections =
    configuredSectionValues && configuredSectionValues.length > 0
      ? configuredSectionValues
      : getConfiguredSectionsForGrade(grade).map((s) => s.value);
  const primarySection = sections[0] || 'A';
  const secondSection = sections[1] || primarySection;
  const yr = meta.birthYear;
  const yrBn = toBnDigits(yr);

  if (!meta.isSecondaryStream) {
    const optList = getValidOptionalSubjectsForGrade(grade, 'সাধারণ');
    const optPrimary = optList[0] || {
      code: '134',
      nameBn: 'কৃষি শিক্ষা',
      nameEn: 'Agriculture Studies',
    };
    const optSecondary = optList[1] || optPrimary;

    if (lang === 'bn') {
      return [
        {
          রোল: '০১',
          শ্রেণি: meta.labelBn,
          শাখা: primarySection,
          'শিক্ষার্থীর নাম': 'নুসরাত জাহান মিম',
          লিঙ্গ: 'মহিলা',
          'পিতার নাম': 'আব্দুর রহিম',
          'মাতার নাম': 'রোকেয়া বেগম',
          ধর্ম: 'ইসলাম',
          'জন্ম নিবন্ধন নম্বর': `${yrBn}১৫১১৮৪৭১০২৩০১`,
          'জন্ম তারিখ': `১২/০৩/${yrBn}`,
          'রক্তের গ্রুপ': 'O+',
          ঠিকানা: 'পূর্ব বরইতলী, চকরিয়া, কক্সবাজার',
          মোবাইল: '০১৮১২৩৪৫৬০১',
          'ঐচ্ছিক বিষয়': optPrimary.nameBn,
        },
        {
          রোল: '০২',
          শ্রেণি: meta.labelBn,
          শাখা: primarySection,
          'শিক্ষার্থীর নাম': 'রাফিউল ইসলাম সামি',
          লিঙ্গ: 'পুরুষ',
          'পিতার নাম': 'শফিকুল ইসলাম',
          'মাতার নাম': 'সালমা আক্তার',
          ধর্ম: 'ইসলাম',
          'জন্ম নিবন্ধন নম্বর': `${yrBn}১৫১১৮৪৭১০২৩০২`,
          'জন্ম তারিখ': `২৪/০৭/${yrBn}`,
          'রক্তের গ্রুপ': 'A+',
          ঠিকানা: 'দক্ষিণ বরইতলী, চকরিয়া, কক্সবাজার',
          মোবাইল: '০১৮১২৩৪৫৬০২',
          'ঐচ্ছিক বিষয়': optPrimary.nameBn,
        },
        {
          রোল: '০৩',
          শ্রেণি: meta.labelBn,
          শাখা: secondSection,
          'শিক্ষার্থীর নাম': 'অর্পিতা দাশ পূজা',
          লিঙ্গ: 'মহিলা',
          'পিতার নাম': 'রতন কুমার দাশ',
          'মাতার নাম': 'সীমা রানী দাশ',
          ধর্ম: 'হিন্দু',
          'জন্ম নিবন্ধন নম্বর': `${yrBn}১৫১১৮৪৭১০২৩০৩`,
          'জন্ম তারিখ': `০৯/১১/${yrBn}`,
          'রক্তের গ্রুপ': 'B+',
          ঠিকানা: 'মাস্টারপাড়া, বরইতলী, চকরিয়া, কক্সবাজার',
          মোবাইল: '০১৭১২৩৪৫৬০৩',
          'ঐচ্ছিক বিষয়': optSecondary.nameBn,
        },
        {
          রোল: '০৪',
          শ্রেণি: meta.labelBn,
          শাখা: secondSection,
          'শিক্ষার্থীর নাম': 'মাহমুদুল হাসান নাবিল',
          লিঙ্গ: 'পুরুষ',
          'পিতার নাম': 'কামাল উদ্দিন',
          'মাতার নাম': 'নাজমা বেগম',
          ধর্ম: 'ইসলাম',
          'জন্ম নিবন্ধন নম্বর': `${yrBn}১৫১১৮৪৭১০২৩০৪`,
          'জন্ম তারিখ': `১৯/০৫/${yrBn}`,
          'রক্তের গ্রুপ': 'AB+',
          ঠিকানা: 'গোয়াবাগান, বরইতলী, চকরিয়া, কক্সবাজার',
          মোবাইল: '০১৮১২৩৪৫৬০৪',
          'ঐচ্ছিক বিষয়': optPrimary.nameBn,
        },
      ];
    }

    return [
      {
        Roll: '01',
        Class: meta.labelEn,
        Section: primarySection,
        'Student Name': 'Nusrat Jahan Mim',
        Gender: 'Female',
        "Father's Name": 'Abdur Rahim',
        "Mother's Name": 'Rokeya Begum',
        Religion: 'Islam',
        'Birth Registration No': `${yr}1511847102301`,
        'Date of Birth': `${yr}-03-12`,
        'Blood Group': 'O+',
        Address: 'East Baraitali, Chakaria, Coxs Bazar',
        Mobile: '01812345601',
        'Optional Subject': optPrimary.nameEn,
      },
      {
        Roll: '02',
        Class: meta.labelEn,
        Section: primarySection,
        'Student Name': 'Rafiul Islam Sami',
        Gender: 'Male',
        "Father's Name": 'Shafiqul Islam',
        "Mother's Name": 'Salma Akhter',
        Religion: 'Islam',
        'Birth Registration No': `${yr}1511847102302`,
        'Date of Birth': `${yr}-07-24`,
        'Blood Group': 'A+',
        Address: 'South Baraitali, Chakaria, Coxs Bazar',
        Mobile: '01812345602',
        'Optional Subject': optPrimary.nameEn,
      },
      {
        Roll: '03',
        Class: meta.labelEn,
        Section: secondSection,
        'Student Name': 'Arpita Das Puja',
        Gender: 'Female',
        "Father's Name": 'Ratan Kumar Das',
        "Mother's Name": 'Sima Rani Das',
        Religion: 'Hindu',
        'Birth Registration No': `${yr}1511847102303`,
        'Date of Birth': `${yr}-11-09`,
        'Blood Group': 'B+',
        Address: 'Masterpara, Baraitali, Chakaria, Coxs Bazar',
        Mobile: '01712345603',
        'Optional Subject': optSecondary.nameEn,
      },
      {
        Roll: '04',
        Class: meta.labelEn,
        Section: secondSection,
        'Student Name': 'Mahmudul Hasan Nabil',
        Gender: 'Male',
        "Father's Name": 'Kamal Uddin',
        "Mother's Name": 'Najma Begum',
        Religion: 'Islam',
        'Birth Registration No': `${yr}1511847102304`,
        'Date of Birth': `${yr}-05-19`,
        'Blood Group': 'AB+',
        Address: 'Goabagan, Baraitali, Chakaria, Coxs Bazar',
        Mobile: '01812345604',
        'Optional Subject': optPrimary.nameEn,
      },
    ];
  }

  // ─── CLASSES 9 & 10 (Configured Academic Streams + Valid 4th Subjects) ───
  const configuredGroups = getConfiguredGroupsForGrade(grade);
  const activeGroupSet = new Set(configuredGroups.map((g) => g.groupBn));
  const includeClass10SscRoll = grade === '10th';

  const sciOpt = getValidOptionalSubjectsForGrade(grade, 'বিজ্ঞান');
  const humOpt = getValidOptionalSubjectsForGrade(grade, 'মানবিক');
  const busOpt = getValidOptionalSubjectsForGrade(grade, 'ব্যবসায় শিক্ষা');

  const sciFirst = sciOpt[0] || { nameBn: 'উচ্চতর গণিত', nameEn: 'Higher Mathematics' };
  const sciSecond = sciOpt[1] || { nameBn: 'কৃষি শিক্ষা', nameEn: 'Agriculture Studies' };
  const humFirst = humOpt[0] || { nameBn: 'কৃষি শিক্ষা', nameEn: 'Agriculture Studies' };
  const busFirst = busOpt[0] || { nameBn: 'কৃষি শিক্ষা', nameEn: 'Agriculture Studies' };

  if (lang === 'bn') {
    const allBnRows: Array<{ group: 'বিজ্ঞান' | 'মানবিক' | 'ব্যবসায় শিক্ষা'; row: Record<string, string> }> = [
      {
        group: 'বিজ্ঞান',
        row: {
          রোল: '০১',
          শ্রেণি: meta.labelBn,
          বিভাগ: 'বিজ্ঞান',
          শাখা: primarySection,
          'শিক্ষার্থীর নাম': 'সাদিয়া বিনতে সুলতান',
          লিঙ্গ: 'মহিলা',
          'পিতার নাম': 'সুলতান মাহমুদ',
          'মাতার নাম': 'নাছিমা আক্তার',
          ধর্ম: 'ইসলাম',
          'রেজিস্ট্রেশন নম্বর': '২১১৫৬৮৪৩০১',
          ...(includeClass10SscRoll
            ? { 'এসএসসি রোল': '১০৬১৮১' }
            : { 'জন্ম নিবন্ধন নম্বর': `${yrBn}১৫১১৮৪৭১০৪৩০১` }),
          'জন্ম তারিখ': `১৮/০৯/${yrBn}`,
          ঠিকানা: 'পূর্ব বরইতলী, চকরিয়া, কক্সবাজার',
          মোবাইল: '০১৮১২৩৪৫৬০১',
          'ঐচ্ছিক বিষয়': sciFirst.nameBn,
        },
      },
      {
        group: 'বিজ্ঞান',
        row: {
          রোল: '০২',
          শ্রেণি: meta.labelBn,
          বিভাগ: 'বিজ্ঞান',
          শাখা: primarySection,
          'শিক্ষার্থীর নাম': 'তাহমিদ ইসলাম চৌধুরী',
          লিঙ্গ: 'পুরুষ',
          'পিতার নাম': 'নুরুল ইসলাম চৌধুরী',
          'মাতার নাম': 'আমেনা বেগম',
          ধর্ম: 'ইসলাম',
          'রেজিস্ট্রেশন নম্বর': '২১১৫৬৮৪৩০২',
          ...(includeClass10SscRoll
            ? { 'এসএসসি রোল': '১০৬১৮২' }
            : { 'জন্ম নিবন্ধন নম্বর': `${yrBn}১৫১১৮৪৭১০৪৩০২` }),
          'জন্ম তারিখ': `১৫/০৩/${yrBn}`,
          ঠিকানা: 'দক্ষিণ বরইতলী, চকরিয়া, কক্সবাজার',
          মোবাইল: '০১৮১২৩৪৫৬০২',
          'ঐচ্ছিক বিষয়': sciSecond.nameBn,
        },
      },
      {
        group: 'মানবিক',
        row: {
          রোল: '০১',
          শ্রেণি: meta.labelBn,
          বিভাগ: 'মানবিক',
          শাখা: primarySection,
          'শিক্ষার্থীর নাম': 'ফারহানা আক্তার মিলি',
          লিঙ্গ: 'মহিলা',
          'পিতার নাম': 'মফিজুর রহমান',
          'মাতার নাম': 'হাসিনা বেগম',
          ধর্ম: 'ইসলাম',
          'রেজিস্ট্রেশন নম্বর': '২১১৫৬৮৪৩০৩',
          ...(includeClass10SscRoll
            ? { 'এসএসসি রোল': '১০৬১৮৩' }
            : { 'জন্ম নিবন্ধন নম্বর': `${yrBn}১৫১১৮৪৭১০৪৩০৩` }),
          'জন্ম তারিখ': `০৩/১২/${yrBn}`,
          ঠিকানা: 'গোয়াবাগান, বরইতলী, চকরিয়া, কক্সবাজার',
          মোবাইল: '০১৮১২৩৪৫৬০৩',
          'ঐচ্ছিক বিষয়': humFirst.nameBn,
        },
      },
      {
        group: 'মানবিক',
        row: {
          রোল: '০২',
          শ্রেণি: meta.labelBn,
          বিভাগ: 'মানবিক',
          শাখা: primarySection,
          'শিক্ষার্থীর নাম': 'অনিন্দ্য পাল দীপ',
          লিঙ্গ: 'পুরুষ',
          'পিতার নাম': 'সুনীল কুমার পাল',
          'মাতার নাম': 'সুচিত্রা সেন পাল',
          ধর্ম: 'হিন্দু',
          'রেজিস্ট্রেশন নম্বর': '২১১৫৬৮৪৩০৪',
          ...(includeClass10SscRoll
            ? { 'এসএসসি রোল': '১০৬১৮৪' }
            : { 'জন্ম নিবন্ধন নম্বর': `${yrBn}১৫১১৮৪৭১০৪৩০৪` }),
          'জন্ম তারিখ': `১০/০৫/${yrBn}`,
          ঠিকানা: 'শান্তিবাজার, হারবাং, চকরিয়া, কক্সবাজার',
          মোবাইল: '০১৭১২৩৪৫৬০৪',
          'ঐচ্ছিক বিষয়': humFirst.nameBn,
        },
      },
      {
        group: 'ব্যবসায় শিক্ষা',
        row: {
          রোল: '০১',
          শ্রেণি: meta.labelBn,
          বিভাগ: 'ব্যবসায় শিক্ষা',
          শাখা: primarySection,
          'শিক্ষার্থীর নাম': 'তানভীর আহমেদ রিফাত',
          লিঙ্গ: 'পুরুষ',
          'পিতার নাম': 'কামরুল আহসান',
          'মাতার নাম': 'শাহিনুর বেগম',
          ধর্ম: 'ইসলাম',
          'রেজিস্ট্রেশন নম্বর': '২১১৫৬৮৪৩০৫',
          ...(includeClass10SscRoll
            ? { 'এসএসসি রোল': '১০৬১৮৫' }
            : { 'জন্ম নিবন্ধন নম্বর': `${yrBn}১৫১১৮৪৭১০৪৩০৫` }),
          'জন্ম তারিখ': `২৫/০১/${yrBn}`,
          ঠিকানা: 'কলেজ রোড, চকরিয়া, কক্সবাজার',
          মোবাইল: '০১৮১২৩৪৫৬০৫',
          'ঐচ্ছিক বিষয়': busFirst.nameBn,
        },
      },
      {
        group: 'ব্যবসায় শিক্ষা',
        row: {
          রোল: '০২',
          শ্রেণি: meta.labelBn,
          বিভাগ: 'ব্যবসায় শিক্ষা',
          শাখা: primarySection,
          'শিক্ষার্থীর নাম': 'শ্রাবন্তী দাশ তিথী',
          লিঙ্গ: 'মহিলা',
          'পিতার নাম': 'সুধীর চন্দ্র দাশ',
          'মাতার নাম': 'সন্ধ্যা রানী দাশ',
          ধর্ম: 'হিন্দু',
          'রেজিস্ট্রেশন নম্বর': '২১১৫৬৮৪৩০৬',
          ...(includeClass10SscRoll
            ? { 'এসএসসি রোল': '১০৬১৮৬' }
            : { 'জন্ম নিবন্ধন নম্বর': `${yrBn}১৫১১৮৪৭১০৪৩০৬` }),
          'জন্ম তারিখ': `১৪/০৮/${yrBn}`,
          ঠিকানা: 'মাস্টারপাড়া, বরইতলী, চকরিয়া, কক্সবাজার',
          মোবাইল: '০১৭১২৩৪৫৬০৬',
          'ঐচ্ছিক বিষয়': 'গার্হস্থ্য বিজ্ঞান',
        },
      },
    ];

    const filtered = allBnRows.filter((item) => activeGroupSet.has(item.group)).map((i) => i.row);
    return filtered.length > 0 ? filtered : allBnRows.map((i) => i.row);
  }

  const allEnRows: Array<{ group: 'বিজ্ঞান' | 'মানবিক' | 'ব্যবসায় শিক্ষা'; row: Record<string, string> }> = [
    {
      group: 'বিজ্ঞান',
      row: {
        Roll: '01',
        Class: meta.labelEn,
        Group: 'Science',
        Section: primarySection,
        'Student Name': 'Sadia Binte Sultan',
        Gender: 'Female',
        "Father's Name": 'Sultan Mahmud',
        "Mother's Name": 'Nasima Akhter',
        Religion: 'Islam',
        'Registration Number': '2115684301',
        ...(includeClass10SscRoll
          ? { 'SSC Roll': '106181' }
          : { 'Birth Registration No': `${yr}1511847104301` }),
        'Date of Birth': `${yr}-09-18`,
        Address: 'East Baraitali, Chakaria, Coxs Bazar',
        Mobile: '01812345601',
        'Optional Subject': sciFirst.nameEn,
      },
    },
    {
      group: 'বিজ্ঞান',
      row: {
        Roll: '02',
        Class: meta.labelEn,
        Group: 'Science',
        Section: primarySection,
        'Student Name': 'Tahmid Islam Chowdhury',
        Gender: 'Male',
        "Father's Name": 'Nurul Islam Chowdhury',
        "Mother's Name": 'Amena Begum',
        Religion: 'Islam',
        'Registration Number': '2115684302',
        ...(includeClass10SscRoll
          ? { 'SSC Roll': '106182' }
          : { 'Birth Registration No': `${yr}1511847104302` }),
        'Date of Birth': `${yr}-03-15`,
        Address: 'South Baraitali, Chakaria, Coxs Bazar',
        Mobile: '01812345602',
        'Optional Subject': sciSecond.nameEn,
      },
    },
    {
      group: 'মানবিক',
      row: {
        Roll: '01',
        Class: meta.labelEn,
        Group: 'Humanities',
        Section: primarySection,
        'Student Name': 'Farhana Akhter Mili',
        Gender: 'Female',
        "Father's Name": 'Mofizur Rahman',
        "Mother's Name": 'Hasina Begum',
        Religion: 'Islam',
        'Registration Number': '2115684303',
        ...(includeClass10SscRoll
          ? { 'SSC Roll': '106183' }
          : { 'Birth Registration No': `${yr}1511847104303` }),
        'Date of Birth': `${yr}-12-03`,
        Address: 'Goabagan, Baraitali, Chakaria, Coxs Bazar',
        Mobile: '01812345603',
        'Optional Subject': humFirst.nameEn,
      },
    },
    {
      group: 'মানবিক',
      row: {
        Roll: '02',
        Class: meta.labelEn,
        Group: 'Humanities',
        Section: primarySection,
        'Student Name': 'Anindya Paul Dip',
        Gender: 'Male',
        "Father's Name": 'Sunil Kumar Paul',
        "Mother's Name": 'Suchitra Sen Paul',
        Religion: 'Hindu',
        'Registration Number': '2115684304',
        ...(includeClass10SscRoll
          ? { 'SSC Roll': '106184' }
          : { 'Birth Registration No': `${yr}1511847104304` }),
        'Date of Birth': `${yr}-05-10`,
        Address: 'Shantibazar, Harbang, Chakaria, Coxs Bazar',
        Mobile: '01712345604',
        'Optional Subject': humFirst.nameEn,
      },
    },
    {
      group: 'ব্যবসায় শিক্ষা',
      row: {
        Roll: '01',
        Class: meta.labelEn,
        Group: 'Business Studies',
        Section: primarySection,
        'Student Name': 'Tanvir Ahmed Rifat',
        Gender: 'Male',
        "Father's Name": 'Kamrul Ahsan',
        "Mother's Name": 'Shahinur Begum',
        Religion: 'Islam',
        'Registration Number': '2115684305',
        ...(includeClass10SscRoll
          ? { 'SSC Roll': '106185' }
          : { 'Birth Registration No': `${yr}1511847104305` }),
        'Date of Birth': `${yr}-01-25`,
        Address: 'College Road, Chakaria, Coxs Bazar',
        Mobile: '01812345605',
        'Optional Subject': busFirst.nameEn,
      },
    },
    {
      group: 'ব্যবসায় শিক্ষা',
      row: {
        Roll: '02',
        Class: meta.labelEn,
        Group: 'Business Studies',
        Section: primarySection,
        'Student Name': 'Srabanti Das Tithi',
        Gender: 'Female',
        "Father's Name": 'Sudhir Chandra Das',
        "Mother's Name": 'Sandhya Rani Das',
        Religion: 'Hindu',
        'Registration Number': '2115684306',
        ...(includeClass10SscRoll
          ? { 'SSC Roll': '106186' }
          : { 'Birth Registration No': `${yr}1511847104306` }),
        'Date of Birth': `${yr}-08-14`,
        Address: 'Masterpara, Baraitali, Chakaria, Coxs Bazar',
        Mobile: '01712345606',
        'Optional Subject': 'Home Science',
      },
    },
  ];

  const filteredEn = allEnRows.filter((item) => activeGroupSet.has(item.group)).map((i) => i.row);
  return filteredEn.length > 0 ? filteredEn : allEnRows.map((i) => i.row);
}

/**
 * Builds grade-accurate curriculum reference rows for Sheet 2 of the Excel workbook
 * so teachers/operators see the exact NCTB subjects of the selected class (and zero wrong-grade subjects).
 */
export function buildBulkClassCurriculumRows(
  grade: BulkTemplateGradeKey,
  lang: 'bn' | 'en' = 'bn',
): Record<string, string | number>[] {
  const meta = getBulkTemplateMetadata(grade);
  const rows: Record<string, string | number>[] = [];

  if (!meta.isSecondaryStream) {
    const subjects = getActiveCurriculumSubjects(grade, 'সাধারণ').filter(
      (s) => !isExclusiveClass9To10Subject(s),
    );
    subjects.forEach((s, idx) => {
      if (lang === 'bn') {
        rows.push({
          'ক্র.নং': toBnDigits(idx + 1),
          শ্রেণি: meta.labelBn,
          'বিষয় কোড': s.code,
          'বিষয়ের নাম': cleanSubjectLabelBn(s),
          ধরন: s.category || 'আবশ্যিক',
          পূর্ণমান: s.fullMarks || 100,
          লিখিত: s.cq || 0,
          MCQ: s.mcq || 0,
          'ব্যবহারিক / CA': (s.practical || 0) + (s.ca || 0),
        });
      } else {
        rows.push({
          SL: idx + 1,
          Class: meta.labelEn,
          'Subject Code': s.code,
          'Subject Name': cleanSubjectLabelEn(s),
          Category: s.category === '৪র্থ বিষয়' ? 'Optional (4th)' : 'Compulsory',
          'Full Marks': s.fullMarks || 100,
          Written: s.cq || 0,
          MCQ: s.mcq || 0,
          'Practical / CA': (s.practical || 0) + (s.ca || 0),
        });
      }
    });
    return rows;
  }

  const groups = getConfiguredGroupsForGrade(grade);
  const seenKey = new Set<string>();
  let sl = 1;

  for (const grp of groups) {
    const subjects = getActiveCurriculumSubjects(grade, grp.groupBn);
    for (const s of subjects) {
      const scopeTag = s.group === 'সাধারণ' ? 'সকল বিভাগ (আবশ্যিক)' : grp.groupBn;
      const scopeTagEn = s.group === 'সাধারণ' ? 'All Groups (Compulsory)' : grp.labelEn;
      const dedup = `${s.code}::${scopeTag}`;
      if (seenKey.has(dedup)) continue;
      seenKey.add(dedup);

      if (lang === 'bn') {
        rows.push({
          'ক্র.নং': toBnDigits(sl++),
          শ্রেণি: meta.labelBn,
          বিভাগ: scopeTag,
          'বিষয় কোড': s.code,
          'বিষয়ের নাম': cleanSubjectLabelBn(s),
          ধরন: s.category || 'আবশ্যিক',
          পূর্ণমান: s.fullMarks || 100,
          লিখিত: s.cq || 0,
          MCQ: s.mcq || 0,
          ব্যবহারিক: s.practical || 0,
        });
      } else {
        rows.push({
          SL: sl++,
          Class: meta.labelEn,
          Group: scopeTagEn,
          'Subject Code': s.code,
          'Subject Name': cleanSubjectLabelEn(s),
          Category:
            s.category === '৪র্থ বিষয়'
              ? '4th Subject'
              : s.category === 'ঐচ্ছিক'
                ? 'Elective'
                : 'Compulsory',
          'Full Marks': s.fullMarks || 100,
          Written: s.cq || 0,
          MCQ: s.mcq || 0,
          Practical: s.practical || 0,
        });
      }
    }
  }

  return rows;
}

/**
 * Builds the grade-specific Field Specification Guide shown in UI and Sheet 3 of the Excel template.
 */
export function buildBulkFieldGuideRows(
  grade: BulkTemplateGradeKey,
  configuredSectionValues?: string[],
): BulkFieldGuideRow[] {
  const meta = getBulkTemplateMetadata(grade);
  const sections =
    configuredSectionValues && configuredSectionValues.length > 0
      ? configuredSectionValues
      : getConfiguredSectionsForGrade(grade).map((s) => s.value);
  const secSample = sections.join(' / ') || 'A';
  const yr = meta.birthYear;
  const yrBn = toBnDigits(yr);

  if (!meta.isSecondaryStream) {
    const optSubjects = getValidOptionalSubjectsForGrade(grade, 'সাধারণ');
    const optBn = optSubjects.map((o) => o.nameBn).join(' / ') || 'কৃষি শিক্ষা';
    const optEn = optSubjects.map((o) => o.nameEn).join(' / ') || 'Agriculture Studies';

    return [
      {
        field: 'Roll',
        bnName: 'রোল',
        required: 'আবশ্যক',
        sampleEn: '01',
        sampleBn: '০১',
        desc: `${meta.labelBn}-এর শাখাভিত্তিক রোল নম্বর`,
      },
      {
        field: 'Class',
        bnName: 'শ্রেণি',
        required: 'স্বয়ংক্রিয়',
        sampleEn: meta.labelEn,
        sampleBn: meta.labelBn,
        desc: `নির্বাচিত শ্রেণি (${meta.labelBn})`,
      },
      {
        field: 'Section',
        bnName: 'শাখা',
        required: 'আবশ্যক',
        sampleEn: secSample,
        sampleBn: secSample,
        desc: `শ্রেণি ও শাখা সেটআপ অনুযায়ী শাখা (${secSample})`,
      },
      {
        field: 'Student Name',
        bnName: 'শিক্ষার্থীর নাম',
        required: 'আবশ্যক',
        sampleEn: 'Nusrat Jahan Mim',
        sampleBn: 'নুসরাত জাহান মিম',
        desc: 'শিক্ষার্থীর পূর্ণাঙ্গ বাংলা বা ইংরেজি নাম',
      },
      {
        field: 'Gender',
        bnName: 'লিঙ্গ',
        required: 'ঐচ্ছিক',
        sampleEn: 'Male / Female',
        sampleBn: 'পুরুষ / মহিলা',
        desc: 'পুরুষ (Male) বা মহিলা (Female)',
      },
      {
        field: "Father's Name",
        bnName: 'পিতার নাম',
        required: 'ঐচ্ছিক',
        sampleEn: 'Abdur Rahim',
        sampleBn: 'আব্দুর রহিম',
        desc: 'পিতার পূর্ণ নাম',
      },
      {
        field: "Mother's Name",
        bnName: 'মাতার নাম',
        required: 'ঐচ্ছিক',
        sampleEn: 'Rokeya Begum',
        sampleBn: 'রোকেয়া বেগম',
        desc: 'মাতার পূর্ণ নাম',
      },
      {
        field: 'Religion',
        bnName: 'ধর্ম',
        required: 'ঐচ্ছিক',
        sampleEn: 'Islam / Hindu / Buddhist / Christian',
        sampleBn: 'ইসলাম / হিন্দু / বৌদ্ধ / খ্রিস্টান',
        desc: 'ধর্ম অনুযায়ী স্বয়ংক্রিয়ভাবে ধর্ম বিষয় নির্ধারিত হবে',
      },
      {
        field: 'Birth Registration No',
        bnName: 'জন্ম নিবন্ধন নম্বর',
        required: 'ঐচ্ছিক',
        sampleEn: `${yr}1511847102301`,
        sampleBn: `${yrBn}১৫১১৮৪৭১০২৩০১`,
        desc: '১৭ ডিজিটের অনলাইন জন্ম নিবন্ধন নম্বর',
      },
      {
        field: 'Date of Birth',
        bnName: 'জন্ম তারিখ',
        required: 'ঐচ্ছিক',
        sampleEn: `${yr}-03-12`,
        sampleBn: `১২/০৩/${yrBn}`,
        desc: 'YYYY-MM-DD অথবা DD/MM/YYYY ফরম্যাট',
      },
      {
        field: 'Blood Group',
        bnName: 'রক্তের গ্রুপ',
        required: 'ঐচ্ছিক',
        sampleEn: 'O+ / A+ / B+ / AB+',
        sampleBn: 'O+ / A+ / B+ / AB+',
        desc: 'রক্তের গ্রুপ (আইডি কার্ডের জন্য প্রযোজ্য)',
      },
      {
        field: 'Address',
        bnName: 'ঠিকানা',
        required: 'ঐচ্ছিক',
        sampleEn: 'East Baraitali, Chakaria',
        sampleBn: 'পূর্ব বরইতলী, চকরিয়া',
        desc: 'বর্তমান বা স্থায়ী ঠিকানা',
      },
      {
        field: 'Mobile',
        bnName: 'মোবাইল',
        required: 'প্রস্তাবিত',
        sampleEn: '01812345601',
        sampleBn: '০১৮১২৩৪৫৬০১',
        desc: '১১ ডিজিটের অভিভাবকের সচল মোবাইল নম্বর',
      },
      {
        field: 'Optional Subject',
        bnName: 'ঐচ্ছিক বিষয়',
        required: 'ঐচ্ছিক',
        sampleEn: optEn,
        sampleBn: optBn,
        desc: `${meta.labelBn}-এর নির্ধারিত ৪র্থ/ঐচ্ছিক বিষয় (${optBn})`,
      },
    ];
  }

  return [
    {
      field: 'Roll',
      bnName: 'রোল',
      required: 'আবশ্যক',
      sampleEn: '01',
      sampleBn: '০১',
      desc: 'বিভাগভিত্তিক শিক্ষার্থীর রোল নম্বর',
    },
    {
      field: 'Class',
      bnName: 'শ্রেণি',
      required: 'স্বয়ংক্রিয়',
      sampleEn: meta.labelEn,
      sampleBn: meta.labelBn,
      desc: `নির্বাচিত শ্রেণি (${meta.labelBn})`,
    },
    {
      field: 'Group',
      bnName: 'বিভাগ',
      required: 'আবশ্যক',
      sampleEn: 'Science / Humanities / Business Studies',
      sampleBn: 'বিজ্ঞান / মানবিক / ব্যবসায় শিক্ষা',
      desc: `${meta.labelBn}-এর নির্ধারিত বিভাগ`,
    },
    {
      field: 'Section',
      bnName: 'শাখা',
      required: 'ঐচ্ছিক',
      sampleEn: secSample,
      sampleBn: secSample,
      desc: 'শাখা কোড (যেমন: A)',
    },
    {
      field: 'Student Name',
      bnName: 'শিক্ষার্থীর নাম',
      required: 'আবশ্যক',
      sampleEn: 'Sadia Binte Sultan',
      sampleBn: 'সাদিয়া বিনতে সুলতান',
      desc: 'শিক্ষার্থীর পূর্ণাঙ্গ নাম',
    },
    {
      field: 'Gender',
      bnName: 'লিঙ্গ',
      required: 'ঐচ্ছিক',
      sampleEn: 'Male / Female',
      sampleBn: 'পুরুষ / মহিলা',
      desc: 'পুরুষ (Male) বা মহিলা (Female)',
    },
    {
      field: "Father's Name",
      bnName: 'পিতার নাম',
      required: 'ঐচ্ছিক',
      sampleEn: 'Sultan Mahmud',
      sampleBn: 'সুলতান মাহমুদ',
      desc: 'পিতার পূর্ণ নাম',
    },
    {
      field: "Mother's Name",
      bnName: 'মাতার নাম',
      required: 'ঐচ্ছিক',
      sampleEn: 'Nasima Akhter',
      sampleBn: 'নাছিমা আক্তার',
      desc: 'মাতার পূর্ণ নাম',
    },
    {
      field: 'Religion',
      bnName: 'ধর্ম',
      required: 'ঐচ্ছিক',
      sampleEn: 'Islam / Hindu / Buddhist / Christian',
      sampleBn: 'ইসলাম / হিন্দু / বৌদ্ধ / খ্রিস্টান',
      desc: 'ধর্মবিশ্বাস',
    },
    {
      field: 'Registration Number',
      bnName: 'রেজিস্ট্রেশন নম্বর',
      required: 'ঐচ্ছিক',
      sampleEn: '2115684301',
      sampleBn: '২১১৫৬৮৪৩০১',
      desc: 'শিক্ষা বোর্ড প্রদত্ত রেজিস্ট্রেশন নম্বর',
    },
    grade === '10th'
      ? {
          field: 'SSC Roll',
          bnName: 'এসএসসি রোল',
          required: 'ঐচ্ছিক',
          sampleEn: '106181',
          sampleBn: '১০৬১৮১',
          desc: 'বোর্ড প্রদত্ত এসএসসি রোল নম্বর',
        }
      : {
          field: 'Birth Registration No',
          bnName: 'জন্ম নিবন্ধন নম্বর',
          required: 'ঐচ্ছিক',
          sampleEn: `${yr}1511847104301`,
          sampleBn: `${yrBn}১৫১১৮৪৭১০৪৩০১`,
          desc: '১৭ ডিজিটের অনলাইন জন্ম নিবন্ধন নম্বর',
        },
    {
      field: 'Date of Birth',
      bnName: 'জন্ম তারিখ',
      required: 'ঐচ্ছিক',
      sampleEn: `${yr}-09-18`,
      sampleBn: `১৮/০৯/${yrBn}`,
      desc: 'YYYY-MM-DD অথবা DD/MM/YYYY',
    },
    {
      field: 'Address',
      bnName: 'ঠিকানা',
      required: 'ঐচ্ছিক',
      sampleEn: 'East Baraitali, Chakaria',
      sampleBn: 'পূর্ব বরইতলী, চকরিয়া',
      desc: 'বর্তমান বা স্থায়ী ঠিকানা',
    },
    {
      field: 'Mobile',
      bnName: 'মোবাইল',
      required: 'প্রস্তাবিত',
      sampleEn: '01812345601',
      sampleBn: '০১৮১২৩৪৫৬০১',
      desc: '১১ ডিজিটের অভিভাবকের মোবাইল নম্বর',
    },
    {
      field: 'Optional Subject',
      bnName: 'ঐচ্ছিক বিষয়',
      required: 'ঐচ্ছিক',
      sampleEn: 'Higher Mathematics / Agriculture Studies / Home Science',
      sampleBn: 'উচ্চতর গণিত / কৃষি শিক্ষা / গার্হস্থ্য বিজ্ঞান',
      desc: 'শিক্ষার্থীর নির্ধারিত ৪র্থ বিষয়',
    },
  ];
}
