import { attendanceService } from '@/services/attendanceService';
import { studentService, type Student } from '@/services/studentService';
import {
  ACADEMIC_SESSIONS_STORAGE_KEY,
  DEFAULT_ACADEMIC_SESSIONS,
  normalizeLoadedSessions,
  toAsciiDigits,
} from '@/lib/academicSessionUtils';
import type { MonthlyClassAttendanceItem } from '@/components/dashboard/MonthlyAttendanceChart';
import type { AppLanguage } from '@/services/languageService';

export interface ClassOrderItem {
  key: '6th' | '7th' | '8th' | '9th' | '10th';
  shortLabel: string;
  label: string;
}

export interface ClassDemographicRow {
  gradeKey: string;
  gradeLabel: string;
  male: number;
  female: number;
  unspecifiedGender: number;
  muslim: number;
  hindu: number;
  buddhist: number;
  christian: number;
  other: number;
  unspecified: number;
  stipend: number;
  total: number;
}

export interface GroupStreamRow {
  gradeKey: string;
  gradeLabel: string;
  scienceMale: number;
  scienceFemale: number;
  scienceTotal: number;
  humanitiesMale: number;
  humanitiesFemale: number;
  humanitiesTotal: number;
  commerceMale: number;
  commerceFemale: number;
  commerceTotal: number;
  generalMale: number;
  generalFemale: number;
  generalTotal: number;
  unassignedMale: number;
  unassignedFemale: number;
  unassignedTotal: number;
  total: number;
}

export type AnalyticsGroupFilter =
  | 'all'
  | 'science'
  | 'humanities'
  | 'commerce'
  | 'general'
  | 'unassigned';

export interface AnalyticsFilterOptions {
  session?: string;
  activeSessionYear?: string;
  grade?: string;
  section?: string;
  group?: AnalyticsGroupFilter | string;
  includeTc?: boolean;
}

export interface AnalyticsCsvRow {
  gradeLabel: string;
  subjectName: string;
  assessedCount: number;
  passCount: number;
  failCount: number;
  passRate: number;
  avgMarks: number;
}

export function getDashboardClassOrder(lang: AppLanguage): ClassOrderItem[] {
  return [
    { key: '6th', shortLabel: lang === 'en' ? 'Class 6' : '৬ষ্ঠ', label: lang === 'en' ? 'Class 6' : '৬ষ্ঠ শ্রেণি' },
    { key: '7th', shortLabel: lang === 'en' ? 'Class 7' : '৭ম', label: lang === 'en' ? 'Class 7' : '৭ম শ্রেণি' },
    { key: '8th', shortLabel: lang === 'en' ? 'Class 8' : '৮ম', label: lang === 'en' ? 'Class 8' : '৮ম শ্রেণি' },
    { key: '9th', shortLabel: lang === 'en' ? 'Class 9' : '৯ম', label: lang === 'en' ? 'Class 9' : '৯ম শ্রেণি' },
    { key: '10th', shortLabel: lang === 'en' ? 'Class 10' : '১০ম', label: lang === 'en' ? 'Class 10' : '১০ম শ্রেণি' },
  ];
}

export function matchesGrade(student: Student, gradeKey: string): boolean {
  const g = student.grade || student.gradeBn || '';
  return (
    g === gradeKey ||
    g.includes(gradeKey) ||
    (gradeKey === '6th' && (g.includes('6') || g.includes('৬'))) ||
    (gradeKey === '7th' && (g.includes('7') || g.includes('৭'))) ||
    (gradeKey === '8th' && (g.includes('8') || g.includes('৮'))) ||
    (gradeKey === '9th' && (g.includes('9') || g.includes('৯'))) ||
    (gradeKey === '10th' && (g.includes('10') || g.includes('১০')))
  );
}

export function getGenderBucket(s: Student): 'male' | 'female' | 'unspecified' {
  const gen = (s.gender || '').toString().toLowerCase().trim();
  if (
    gen.includes('female') ||
    gen === 'f' ||
    gen.includes('নারী') ||
    gen.includes('মহিলা') ||
    gen.includes('ছাত্রী') ||
    gen.includes('মেয়ে') ||
    gen.includes('মেয়ে')
  ) {
    return 'female';
  }
  if (
    gen.includes('male') ||
    gen === 'm' ||
    gen.includes('পুরুষ') ||
    gen.includes('ছাত্র') ||
    gen.includes('ছেলে')
  ) {
    return 'male';
  }
  return 'unspecified';
}

export function getReligionBucket(
  s: Student,
): 'muslim' | 'hindu' | 'buddhist' | 'christian' | 'other' | 'unspecified' {
  const rel = (s.religion || (s as { religionBn?: string }).religionBn || '')
    .toString()
    .toLowerCase()
    .trim();
  if (!rel) return 'unspecified';
  if (rel.includes('islam') || rel.includes('ইসলাম') || rel.includes('muslim') || rel.includes('মুসলিম')) {
    return 'muslim';
  }
  if (rel.includes('hindu') || rel.includes('হিন্দু') || rel.includes('sanatan') || rel.includes('সনাতন')) {
    return 'hindu';
  }
  if (rel.includes('buddhist') || rel.includes('বৌদ্ধ')) return 'buddhist';
  if (rel.includes('christian') || rel.includes('খ্রিস্টান') || rel.includes('খ্রিষ্টান')) return 'christian';
  if (rel.includes('other') || rel.includes('অন্যান্য')) return 'other';
  return 'other';
}

export function getGroupBucket(
  s: Student,
): 'science' | 'humanities' | 'commerce' | 'general' | 'unassigned' {
  const grp = (s.group || '').toString().toLowerCase().trim();
  if (!grp) return 'unassigned';
  if (grp.includes('science') || grp.includes('বিজ্ঞান')) return 'science';
  if (grp.includes('humanities') || grp.includes('মানবিক') || grp.includes('arts')) return 'humanities';
  if (
    grp.includes('commerce') ||
    grp.includes('ব্যবসায়') ||
    grp.includes('ব্যবসায়') ||
    grp.includes('business')
  ) {
    return 'commerce';
  }
  if (grp.includes('general') || grp.includes('সাধারণ')) return 'general';
  return 'unassigned';
}

export function normalizeYearToken(raw?: string | number | null): string {
  const ascii = toAsciiDigits(raw ?? '').trim();
  const match = ascii.match(/\d{4}/);
  if (match) return match[0];
  return ascii;
}

export function resolveActiveSessionYear(): string {
  if (typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem(ACADEMIC_SESSIONS_STORAGE_KEY);
      const parsed = raw ? normalizeLoadedSessions(JSON.parse(raw)) : DEFAULT_ACADEMIC_SESSIONS;
      const current = parsed.find((s) => s.isCurrent) || parsed[0];
      if (current?.year) return normalizeYearToken(current.year);
    } catch {
      // Fall through to default
    }
  }
  const fallback = DEFAULT_ACADEMIC_SESSIONS.find((s) => s.isCurrent) || DEFAULT_ACADEMIC_SESSIONS[0];
  return normalizeYearToken(fallback?.year || String(new Date().getFullYear()));
}

export function resolveAvailableAnalyticsSessions(
  students: Student[],
  activeSessionYear?: string,
): string[] {
  const years = new Set<string>();
  const activeYear = normalizeYearToken(activeSessionYear);
  if (activeYear && /^\d{4}$/.test(activeYear)) years.add(activeYear);

  if (typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem(ACADEMIC_SESSIONS_STORAGE_KEY);
      if (raw) {
        for (const s of normalizeLoadedSessions(JSON.parse(raw))) {
          const y = normalizeYearToken(s.year);
          if (/^\d{4}$/.test(y)) years.add(y);
        }
      }
    } catch {
      // Ignore storage errors
    }
  }

  for (const st of students) {
    const y = normalizeYearToken(st.session);
    if (/^\d{4}$/.test(y)) years.add(y);
  }

  return Array.from(years).sort((a, b) => Number(b) - Number(a));
}

export function filterAnalyticsStudents(
  students: Student[],
  options: AnalyticsFilterOptions = {},
): Student[] {
  const {
    session = 'all',
    activeSessionYear,
    grade = 'all',
    section = 'all',
    group = 'all',
    includeTc = false,
  } = options;

  const targetYear = session && session !== 'all' ? normalizeYearToken(session) : 'all';
  const activeYear = normalizeYearToken(activeSessionYear);
  const targetSection = section && section !== 'all' ? section.trim().toLowerCase() : 'all';
  const targetGroup = group && group !== 'all' ? group.trim().toLowerCase() : 'all';

  return students.filter((st) => {
    if (!includeTc && !studentService.isActiveStudent(st)) return false;

    if (targetYear !== 'all') {
      const rawSession = toAsciiDigits(st.session ?? '').trim();
      if (!rawSession) {
        // Legacy untagged students belong only to the active session
        if (!activeYear || targetYear !== activeYear) return false;
      } else {
        const years = rawSession.match(/\d{4}/g);
        if (years) {
          if (years[years.length - 1] !== targetYear && !years.includes(targetYear)) {
            return false;
          }
        } else if (rawSession !== targetYear) {
          return false;
        }
      }
    }

    if (grade && grade !== 'all' && !matchesGrade(st, grade)) {
      return false;
    }

    if (targetSection !== 'all') {
      const sec = (st.section || st.branch || '').toString().trim().toLowerCase();
      if (sec !== targetSection) return false;
    }

    if (targetGroup !== 'all') {
      if (getGroupBucket(st) !== targetGroup) return false;
    }

    return true;
  });
}

export function buildClassDemographics(
  students: Student[],
  classOrder: ClassOrderItem[],
): ClassDemographicRow[] {
  return classOrder.map((c) => {
    const classStudents = students.filter((s) => matchesGrade(s, c.key));
    let male = 0;
    let female = 0;
    let unspecifiedGender = 0;
    let muslim = 0;
    let hindu = 0;
    let buddhist = 0;
    let christian = 0;
    let other = 0;
    let unspecified = 0;
    let stipend = 0;

    classStudents.forEach((s) => {
      const gBucket = getGenderBucket(s);
      if (gBucket === 'female') female++;
      else if (gBucket === 'male') male++;
      else unspecifiedGender++;

      const rBucket = getReligionBucket(s);
      if (rBucket === 'muslim') muslim++;
      else if (rBucket === 'hindu') hindu++;
      else if (rBucket === 'buddhist') buddhist++;
      else if (rBucket === 'christian') christian++;
      else if (rBucket === 'other') other++;
      else unspecified++;

      if (s.isStipend || s.stipendStatus === 'Active') stipend++;
    });

    return {
      gradeKey: c.key,
      gradeLabel: c.label,
      male,
      female,
      unspecifiedGender,
      muslim,
      hindu,
      buddhist,
      christian,
      other,
      unspecified,
      stipend,
      total: classStudents.length,
    };
  });
}

export function buildGroupStreams(students: Student[], lang: AppLanguage): GroupStreamRow[] {
  const groupOrder = [
    { key: '9th', label: lang === 'en' ? 'Class 9' : '৯ম শ্রেণি' },
    { key: '10th', label: lang === 'en' ? 'Class 10' : '১০ম শ্রেণি' },
  ];
  return groupOrder.map((gItem) => {
    const gStudents = students.filter((s) => matchesGrade(s, gItem.key));
    let scienceMale = 0;
    let scienceFemale = 0;
    let humanitiesMale = 0;
    let humanitiesFemale = 0;
    let commerceMale = 0;
    let commerceFemale = 0;
    let generalMale = 0;
    let generalFemale = 0;
    let unassignedMale = 0;
    let unassignedFemale = 0;

    gStudents.forEach((s) => {
      const bucket = getGroupBucket(s);
      const female = getGenderBucket(s) === 'female';
      if (bucket === 'science') {
        if (female) scienceFemale++;
        else scienceMale++;
      } else if (bucket === 'humanities') {
        if (female) humanitiesFemale++;
        else humanitiesMale++;
      } else if (bucket === 'commerce') {
        if (female) commerceFemale++;
        else commerceMale++;
      } else if (bucket === 'general') {
        if (female) generalFemale++;
        else generalMale++;
      } else {
        if (female) unassignedFemale++;
        else unassignedMale++;
      }
    });

    const scienceTotal = scienceMale + scienceFemale;
    const humanitiesTotal = humanitiesMale + humanitiesFemale;
    const commerceTotal = commerceMale + commerceFemale;
    const generalTotal = generalMale + generalFemale;
    const unassignedTotal = unassignedMale + unassignedFemale;
    return {
      gradeKey: gItem.key,
      gradeLabel: gItem.label,
      scienceMale,
      scienceFemale,
      scienceTotal,
      humanitiesMale,
      humanitiesFemale,
      humanitiesTotal,
      commerceMale,
      commerceFemale,
      commerceTotal,
      generalMale,
      generalFemale,
      generalTotal,
      unassignedMale,
      unassignedFemale,
      unassignedTotal,
      total: scienceTotal + humanitiesTotal + commerceTotal + generalTotal + unassignedTotal,
    };
  });
}

export function buildMonthlyAttendanceItems(params: {
  todayStr: string;
  classOrder: ClassOrderItem[];
  demographics: ClassDemographicRow[];
  todayRatesByGrade?: Record<string, number>;
}): MonthlyClassAttendanceItem[] {
  const { todayStr, classOrder, demographics, todayRatesByGrade = {} } = params;
  const ymPrefix = todayStr.slice(0, 7);
  const branches = ['A', 'B', 'C', 'Science', 'Humanities', 'Commerce'];

  return classOrder.map((c, idx) => {
    const demo = demographics[idx];
    const fallbackTodayRate = todayRatesByGrade[c.key] ?? 0;

    let presentSlots = 0;
    let totalSlots = 0;
    if (typeof window !== 'undefined') {
      for (const b of branches) {
        const monthly = attendanceService.getMonthlyClassAttendance(ymPrefix, c.key, b);
        for (const dt of monthly.dates.slice(-5)) {
          const recs = attendanceService.getAttendance(dt, c.key, b);
          presentSlots += recs.filter((r) => r.status === 'Present').length;
          totalSlots += recs.length;
        }
      }
    }

    const monthlyRate =
      totalSlots > 0 ? Math.round((presentSlots / totalSlots) * 100) : Math.round(fallbackTodayRate);

    return {
      gradeKey: c.key,
      gradeLabel: c.shortLabel,
      total: demo?.total || 0,
      boys: demo?.male || 0,
      girls: demo?.female || 0,
      stipend: demo?.stipend || 0,
      attendanceRate: monthlyRate,
      todayRate: Math.round(fallbackTodayRate),
    };
  });
}

function escapeCsvCell(value: string | number): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportAnalyticsRowsToCsv(
  rows: AnalyticsCsvRow[],
  lang: AppLanguage = 'bn',
): string {
  const headers =
    lang === 'en'
      ? ['Class', 'Subject', 'Assessed', 'Passed', 'Failed', 'Pass Rate (%)', 'Average Marks']
      : ['শ্রেণি', 'বিষয়', 'পরীক্ষার্থী', 'উত্তীর্ণ', 'অকৃতকার্য', 'পাসের হার (%)', 'গড় নম্বর'];

  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) =>
      [
        r.gradeLabel,
        r.subjectName,
        r.assessedCount,
        r.passCount,
        r.failCount,
        r.passRate,
        r.avgMarks,
      ]
        .map(escapeCsvCell)
        .join(','),
    ),
  ];

  return `\uFEFF${lines.join('\r\n')}`;
}
