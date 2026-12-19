import { attendanceService } from '@/services/attendanceService';
import type { MonthlyClassAttendanceItem } from '@/components/dashboard/MonthlyAttendanceChart';
import type { AppLanguage } from '@/services/languageService';
import type { Student } from '@/services/studentService';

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
  muslim: number;
  hindu: number;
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
  total: number;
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
  if (rel.includes('islam') || rel.includes('ইসলাম') || rel.includes('muslim') || rel.includes('মুসলিম')) {
    return 'muslim';
  }
  if (rel.includes('hindu') || rel.includes('হিন্দু') || rel.includes('sanatan') || rel.includes('সনাতন')) {
    return 'hindu';
  }
  if (rel.includes('buddhist') || rel.includes('বৌদ্ধ')) return 'buddhist';
  if (rel.includes('christian') || rel.includes('খ্রিস্টান') || rel.includes('খ্রিষ্টান')) return 'christian';
  if (rel.includes('other') || rel.includes('অন্যান্য')) return 'other';
  if (!rel) return 'unspecified';
  return 'other';
}

export function buildClassDemographics(
  students: Student[],
  classOrder: ClassOrderItem[],
): ClassDemographicRow[] {
  return classOrder.map((c) => {
    const classStudents = students.filter((s) => matchesGrade(s, c.key));
    let male = 0;
    let female = 0;
    let muslim = 0;
    let hindu = 0;
    let stipend = 0;

    classStudents.forEach((s) => {
      const gBucket = getGenderBucket(s);
      if (gBucket === 'female') female++;
      else if (gBucket === 'male') male++;

      const rBucket = getReligionBucket(s);
      if (rBucket === 'hindu') hindu++;
      else if (rBucket === 'muslim') muslim++;

      if (s.isStipend || s.stipendStatus === 'Active') stipend++;
    });

    return {
      gradeKey: c.key,
      gradeLabel: c.label,
      male,
      female,
      muslim,
      hindu,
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

    gStudents.forEach((s) => {
      const grp = (s.group || '').toLowerCase();
      const female = getGenderBucket(s) === 'female';
      if (grp.includes('science') || grp.includes('বিজ্ঞান')) {
        if (female) scienceFemale++;
        else scienceMale++;
      } else if (grp.includes('humanities') || grp.includes('মানবিক') || grp.includes('arts')) {
        if (female) humanitiesFemale++;
        else humanitiesMale++;
      } else if (
        grp.includes('commerce') ||
        grp.includes('ব্যবসায়') ||
        grp.includes('ব্যবসায়') ||
        grp.includes('business')
      ) {
        if (female) commerceFemale++;
        else commerceMale++;
      } else {
        if (female) scienceFemale++;
        else scienceMale++;
      }
    });

    const scienceTotal = scienceMale + scienceFemale;
    const humanitiesTotal = humanitiesMale + humanitiesFemale;
    const commerceTotal = commerceMale + commerceFemale;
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
      total: scienceTotal + humanitiesTotal + commerceTotal,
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
