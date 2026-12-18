import { runWithInMemoryCurriculum } from '@/lib/curriculumUtils';
import { runWithInMemoryMarkStorage } from '@/lib/markStorageUtils';
import { parseMeritRollNumber } from '@/lib/meritRankingUtils';
import { expandBilingualExamTokens } from '@/lib/publicApiGuard';
import { getStudentReligion } from '@/lib/religionUtils';
import { toBanglaDigits } from '@/lib/resultPortalUtils';
import { resultService } from '@/services/resultService';

export type BestStudentGradeKey = '6th' | '7th' | '8th' | '9th' | '10th';

export interface AutoSyncedBestStudent {
  id: string;
  name: string;
  class: string;
  gradeKey: BestStudentGradeKey;
  group?: string;
  section?: string;
  roll: string;
  year: string;
  photo: string;
  badgeType: 'trophy' | 'star';
  achievement: string;
  gpa: string;
  gpaValue: number;
  totalObtained: number;
  totalFull: number;
  gradeLetter: string;
  meritPosition: number;
  examTitle: string;
  quote: string;
}

const GRADE_ORDER: Array<{ key: BestStudentGradeKey; classLabelBn: string }> = [
  { key: '6th', classLabelBn: '৬ষ্ঠ শ্রেণি' },
  { key: '7th', classLabelBn: '৭ম শ্রেণি' },
  { key: '8th', classLabelBn: '৮ম শ্রেণি' },
  { key: '9th', classLabelBn: '৯ম শ্রেণি' },
  { key: '10th', classLabelBn: '১০ম শ্রেণি' },
];

export function normalizeBestStudentGradeKey(raw: unknown, rawBn?: unknown): BestStudentGradeKey | null {
  const combined = `${String(raw ?? '')} ${String(rawBn ?? '')}`.toLowerCase();
  if (combined.includes('10') || combined.includes('১০') || combined.includes('দশম') || combined.includes('ten') || combined.includes('ssc')) return '10th';
  if (combined.includes('9') || combined.includes('৯') || combined.includes('নবম') || combined.includes('nine')) return '9th';
  if (combined.includes('8') || combined.includes('৮') || combined.includes('অষ্টম') || combined.includes('eight')) return '8th';
  if (combined.includes('7') || combined.includes('৭') || combined.includes('সপ্তম') || combined.includes('seven')) return '7th';
  if (combined.includes('6') || combined.includes('৬') || combined.includes('ষষ্ঠ') || combined.includes('six')) return '6th';
  return null;
}

function normalizeBestStudentGroup(raw: unknown): {
  groupKey: 'general' | 'science' | 'humanities' | 'business';
  groupBn: string;
  canonicalBranch: string;
} {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s.includes('sci') || s.includes('বিজ্ঞান')) {
    return { groupKey: 'science', groupBn: 'বিজ্ঞান', canonicalBranch: 'Science' };
  }
  if (s.includes('hum') || s.includes('arts') || s.includes('মানবিক')) {
    return { groupKey: 'humanities', groupBn: 'মানবিক', canonicalBranch: 'Humanities' };
  }
  if (s.includes('bus') || s.includes('com') || s.includes('ব্যবস')) {
    return { groupKey: 'business', groupBn: 'ব্যবসায় শিক্ষা', canonicalBranch: 'Commerce' };
  }
  return { groupKey: 'general', groupBn: 'সাধারণ', canonicalBranch: '' };
}

export function pickPublishedExamForBestStudents(
  exams: Array<Record<string, unknown>>
): Record<string, unknown> | null {
  if (!Array.isArray(exams) || exams.length === 0) return null;
  const published = exams.filter(
    (e) => e && (e.resultPublished === true || e.isPublished === true)
  );
  if (published.length === 0) return null;
  const activePublished = published.find((e) => Boolean(e.isActive));
  return activePublished || published[0];
}

export function formatBestStudentGpaBn(gpa: number): string {
  const safe = Number.isFinite(gpa) ? Math.max(0, Math.min(5, gpa)) : 0;
  return `জিপিএ ${toBanglaDigits(safe.toFixed(2))}`;
}

/**
 * Computes real merit-ranked Top Achievers per class (`6th`..`10th`) directly from
 * published exam marks and the official NCTB GPA / Merit engine (`resultService.calculateStudentResult`).
 * Never fabricates `জিপিএ ৫.০০` for ungraded Roll #01 students.
 */
export function computeBestStudentsFromRecords(params: {
  students: Array<Record<string, unknown>>;
  exams: Array<Record<string, unknown>>;
  markEntries?: Record<string, string>;
  curriculumSubjects?: unknown[] | null;
  perClassLimit?: number;
  defaultYear?: string;
}): AutoSyncedBestStudent[] {
  const {
    students,
    exams,
    markEntries,
    curriculumSubjects = null,
    perClassLimit = 3,
    defaultYear = '২০২৬',
  } = params;

  if (!Array.isArray(students) || students.length === 0) return [];
  const publishedExam = pickPublishedExamForBestStudents(exams);
  if (!publishedExam) return [];

  const examTitle = String(publishedExam.title || publishedExam.name || '').trim();
  if (!examTitle) return [];

  // Optional markEntries filtering to ensure we only compute when marks exist for the published exam
  let scopedMarkEntries: Record<string, string> | undefined;
  if (markEntries) {
    const examTokens = expandBilingualExamTokens([
      examTitle,
      String(publishedExam.id || ''),
      String(publishedExam.title || ''),
      String(publishedExam.name || ''),
    ]);
    scopedMarkEntries = {};
    let hasAnyExamKey = false;
    for (const [key, val] of Object.entries(markEntries)) {
      if (!key.startsWith('sms_marks_') || !val) continue;
      const lower = key.toLowerCase();
      if (examTokens.some((tok) => lower.includes(tok))) {
        scopedMarkEntries[key] = val;
        hasAnyExamKey = true;
      }
    }
    if (!hasAnyExamKey) return [];
  }

  const evaluateAll = (): AutoSyncedBestStudent[] => {
    const byGrade = new Map<BestStudentGradeKey, AutoSyncedBestStudent[]>();
    for (const g of GRADE_ORDER) byGrade.set(g.key, []);

    const activeStudents = students.filter((st) => {
      const name = String(st?.name || '').trim();
      if (!name) return false;
      const status = String(st?.status || 'active').toLowerCase();
      return status !== 'inactive' && status !== 'suspended' && status !== 'deleted';
    });

    interface CandidateEntry {
      student: Record<string, unknown>;
      id: string;
      name: string;
      gradeKey: BestStudentGradeKey;
      classLabelBn: string;
      isClass9or10: boolean;
      groupBn: string;
      sectionLabel: string;
      rollStr: string;
      gpa: number;
      gpaWithout4th: number;
      totalObtained: number;
      totalFull: number;
      obtainedPercentage: number;
      gradeLetter: string;
    }

    const candidatesByGrade = new Map<BestStudentGradeKey, CandidateEntry[]>();
    for (const g of GRADE_ORDER) candidatesByGrade.set(g.key, []);

    const seenCandidateKeys = new Set<string>();

    for (const st of activeStudents) {
      const gradeKey = normalizeBestStudentGradeKey(st.grade, st.gradeBn);
      if (!gradeKey) continue;
      const gradeMeta = GRADE_ORDER.find((g) => g.key === gradeKey)!;
      const isClass9or10 = gradeKey === '9th' || gradeKey === '10th';
      const stId = String(st.id || '').trim();
      const rollRaw = String(st.roll || '').trim();
      if (!stId || !rollRaw) continue;

      const dedupKey = `${gradeKey}::${stId}`;
      if (seenCandidateKeys.has(dedupKey)) continue;
      seenCandidateKeys.add(dedupKey);

      const { groupKey, groupBn, canonicalBranch } = normalizeBestStudentGroup(st.group);
      const sectionRaw = String(st.section || st.branch || 'A').trim();
      const effectiveBranch =
        isClass9or10 && groupKey !== 'general' && canonicalBranch
          ? canonicalBranch
          : sectionRaw || 'A';

      const res = resultService.calculateStudentResult({
        examId: examTitle,
        student: {
          id: stId,
          roll: rollRaw,
          name: String(st.name || ''),
          grade: gradeKey,
          section: sectionRaw,
          branch: effectiveBranch,
          group: isClass9or10 ? groupBn : 'সাধারণ',
          optionalSubject: String(st.optionalSubject || ''),
          religion: getStudentReligion(st as { religion?: string; name?: string }),
        },
        grade: gradeKey,
        branch: effectiveBranch,
        group: isClass9or10 ? groupBn : 'সাধারণ',
      });

      if (!res || !res.isPassed || res.totalFullMarks <= 0 || res.gpa <= 0) {
        continue;
      }

      candidatesByGrade.get(gradeKey)!.push({
        student: st,
        id: stId,
        name: String(st.name || '').trim(),
        gradeKey,
        classLabelBn: gradeMeta.classLabelBn,
        isClass9or10,
        groupBn: isClass9or10 && groupKey !== 'general' ? groupBn : '',
        sectionLabel: sectionRaw,
        rollStr: rollRaw,
        gpa: res.gpa,
        gpaWithout4th: res.gpaWithout4th,
        totalObtained: res.totalObtainedMarks,
        totalFull: res.totalFullMarks,
        obtainedPercentage:
          typeof res.obtainedPercentage === 'number'
            ? res.obtainedPercentage
            : res.totalFullMarks > 0
              ? Number(((res.totalObtainedMarks / res.totalFullMarks) * 100).toFixed(2))
              : 0,
        gradeLetter: res.letterGrade || 'A+',
      });
    }

    const gradeRankBuckets: AutoSyncedBestStudent[][] = [];

    for (const gradeMeta of GRADE_ORDER) {
      const list = candidatesByGrade.get(gradeMeta.key) || [];
      if (list.length === 0) continue;

      list.sort((a, b) => {
        if (b.gpa !== a.gpa) return b.gpa - a.gpa;
        if (b.gpaWithout4th !== a.gpaWithout4th) return b.gpaWithout4th - a.gpaWithout4th;
        if (b.totalObtained !== a.totalObtained) return b.totalObtained - a.totalObtained;
        if (b.obtainedPercentage !== a.obtainedPercentage) {
          return b.obtainedPercentage - a.obtainedPercentage;
        }
        return parseMeritRollNumber(a.rollStr) - parseMeritRollNumber(b.rollStr);
      });

      const sliced = list.slice(0, Math.max(1, perClassLimit));
      const rankedItems = sliced.map((cand, rankIdx) => {
        const meritPosition = rankIdx + 1;
        const formattedRoll = toBanglaDigits(cand.rollStr.padStart(2, '0'));
        const rawSession = String(cand.student.session || '').trim();
        const formattedYear = rawSession ? toBanglaDigits(rawSession) : defaultYear;
        const classDisplay = cand.groupBn
          ? `${cand.classLabelBn} (${cand.groupBn})`
          : cand.classLabelBn;
        const achievement =
          meritPosition === 1
            ? cand.gpa >= 5
              ? 'মেধাক্রম #১ • সর্বোচ্চ জিপিএ ৫.০০'
              : `মেধাক্রম #১ • প্রাপ্ত নম্বর ${toBanglaDigits(cand.totalObtained)}/${toBanglaDigits(cand.totalFull)}`
            : `মেধাক্রম #${toBanglaDigits(meritPosition)} • প্রাপ্ত নম্বর ${toBanglaDigits(cand.totalObtained)}/${toBanglaDigits(cand.totalFull)}`;

        return {
          id: cand.id,
          name: cand.name,
          class: classDisplay,
          gradeKey: cand.gradeKey,
          ...(cand.groupBn ? { group: cand.groupBn } : {}),
          ...(cand.sectionLabel ? { section: cand.sectionLabel } : {}),
          roll: formattedRoll,
          year: formattedYear,
          photo: String(cand.student.photoUrl || cand.student.photo || '').trim(),
          badgeType: (meritPosition === 1 ? 'trophy' : 'star') as 'trophy' | 'star',
          achievement,
          gpa: formatBestStudentGpaBn(cand.gpa),
          gpaValue: cand.gpa,
          totalObtained: cand.totalObtained,
          totalFull: cand.totalFull,
          gradeLetter: cand.gradeLetter,
          meritPosition,
          examTitle,
          quote: 'নিয়মিত অধ্যবসায়, শৃঙ্খলা ও শিক্ষকদের সঠিক দিকনির্দেশনাই ভালো ফলাফলের মূল চাবিকাঠি।',
        };
      });

      gradeRankBuckets.push(rankedItems);
    }

    // Interleave by rank tier first (#1 of each class 6th..10th, then #2s, then #3s)
    // so the 4 primary podium cards always showcase distinct classes' real #1 Merit Winners.
    const interleaved: AutoSyncedBestStudent[] = [];
    for (let rankTier = 0; rankTier < Math.max(1, perClassLimit); rankTier++) {
      for (const bucket of gradeRankBuckets) {
        if (bucket[rankTier]) {
          interleaved.push(bucket[rankTier]);
        }
      }
    }

    return interleaved;
  };

  if (scopedMarkEntries) {
    return runWithInMemoryCurriculum(curriculumSubjects, () =>
      runWithInMemoryMarkStorage(scopedMarkEntries!, evaluateAll)
    );
  }

  return evaluateAll();
}
