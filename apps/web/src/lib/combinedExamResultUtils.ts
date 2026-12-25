import { computeUnifiedMeritRanking } from '@/lib/meritRankingUtils';
import { toBanglaDigits } from '@/lib/omr/omrTemplates';
import {
  gpaToLetterGrade,
  type StudentExamResult,
} from '@/services/resultService';

export interface ExamWeightTerm {
  examTitle: string;
  weightPct: number;
}

export interface NormalizedExamWeightTerm extends ExamWeightTerm {
  factor: number; // 0..1 normalized so active terms sum to 1.0
}

export interface CombinedExamStudentInput {
  id: string;
  roll: string;
  name: string;
  grade: string;
  section: string;
  group: string;
}

export interface CombinedExamTermSnapshot {
  examTitle: string;
  weightPct: number;
  hasData: boolean;
  obtainedMarks: number;
  fullMarks: number;
  gpa: number;
  isPassed: boolean;
}

export interface CombinedExamStudentRow extends CombinedExamStudentInput {
  termSnapshots: CombinedExamTermSnapshot[];
  weightedObtained: number;
  weightedFull: number;
  weightedPercentage: number;
  weightedGpaWithout4th: number;
  finalGPA: number;
  letterGrade: string;
  hasFailed: boolean;
  failedCount: number;
  failedSubjects: string[];
  meritPosition: number | null;
  meritTier: 'passed' | 'failed_tier' | 'special_approved' | 'withheld';
}

export function normalizeExamWeights(terms: ExamWeightTerm[]): NormalizedExamWeightTerm[] {
  const valid = terms
    .map((t) => ({
      examTitle: String(t.examTitle || '').trim(),
      weightPct: Math.max(0, Number(t.weightPct) || 0),
    }))
    .filter((t) => t.examTitle.length > 0 && t.weightPct > 0);

  // Deduplicate duplicate exam titles by summing weights
  const deduped = new Map<string, ExamWeightTerm>();
  for (const item of valid) {
    const prev = deduped.get(item.examTitle);
    if (prev) {
      prev.weightPct += item.weightPct;
    } else {
      deduped.set(item.examTitle, { ...item });
    }
  }

  const list = [...deduped.values()];
  const sum = list.reduce((acc, item) => acc + item.weightPct, 0);
  if (sum <= 0) return [];

  return list.map((item) => ({
    ...item,
    factor: item.weightPct / sum,
  }));
}

function pctToNctbGp(pct: number): number {
  if (pct >= 80) return 5.0;
  if (pct >= 70) return 4.0;
  if (pct >= 60) return 3.5;
  if (pct >= 50) return 3.0;
  if (pct >= 40) return 2.0;
  if (pct >= 33) return 1.0;
  return 0.0;
}

export function computeCombinedMultiExamResults(params: {
  students: CombinedExamStudentInput[];
  terms: ExamWeightTerm[];
  evaluateExam: (
    examTitle: string,
    student: CombinedExamStudentInput,
  ) => StudentExamResult | null;
  publishMaxFailCount?: number | null;
}): {
  normalizedTerms: NormalizedExamWeightTerm[];
  rows: CombinedExamStudentRow[];
  passedCount: number;
  failedCount: number;
} {
  const normalizedTerms = normalizeExamWeights(params.terms);
  if (normalizedTerms.length === 0 || params.students.length === 0) {
    return { normalizedTerms, rows: [], passedCount: 0, failedCount: 0 };
  }

  const unranked = params.students.map((st) => {
    const termSnapshots: CombinedExamTermSnapshot[] = [];
    const subjectAgg = new Map<
      string,
      {
        name: string;
        isOptional: boolean;
        weightedObtained: number;
        weightedFull: number;
      }
    >();

    let weightedObtainedSum = 0;
    let weightedFullSum = 0;

    for (const term of normalizedTerms) {
      const res = params.evaluateExam(term.examTitle, st);
      const hasData = Boolean(res && res.totalFullMarks > 0);
      const obtained = hasData && res ? res.totalObtainedMarks : 0;
      const full = hasData && res ? res.totalFullMarks : 0;

      termSnapshots.push({
        examTitle: term.examTitle,
        weightPct: term.weightPct,
        hasData,
        obtainedMarks: obtained,
        fullMarks: full,
        gpa: hasData && res ? res.gpa : 0,
        isPassed: Boolean(hasData && res && res.isPassed),
      });

      weightedObtainedSum += obtained * term.factor;
      weightedFullSum += full * term.factor;

      if (hasData && res && res.subjectMarks) {
        for (const [subKey, entry] of Object.entries(res.subjectMarks)) {
          if (!entry || entry.fullMarks <= 0) continue;
          const prev = subjectAgg.get(subKey) || {
            name: entry.subjectName || subKey,
            isOptional: Boolean(entry.isOptional),
            weightedObtained: 0,
            weightedFull: 0,
          };
          prev.weightedObtained += entry.totalMarks * term.factor;
          prev.weightedFull += entry.fullMarks * term.factor;
          if (entry.isOptional) prev.isOptional = true;
          subjectAgg.set(subKey, prev);
        }
      }
    }

    const weightedObtained = Number(weightedObtainedSum.toFixed(2));
    const weightedFull = Number(weightedFullSum.toFixed(2));
    const weightedPercentage =
      weightedFull > 0 ? Number(((weightedObtained / weightedFull) * 100).toFixed(2)) : 0;

    let compulsoryGpSum = 0;
    let compulsoryCount = 0;
    let optionalBonus = 0;
    const failedSubjects: string[] = [];

    for (const [, sub] of subjectAgg) {
      if (sub.weightedFull <= 0) continue;
      const subPct = (sub.weightedObtained / sub.weightedFull) * 100;
      const gp = pctToNctbGp(subPct);
      if (sub.isOptional) {
        if (gp > 2.0) optionalBonus += gp - 2.0;
      } else {
        compulsoryCount++;
        compulsoryGpSum += gp;
        if (subPct < 33) {
          failedSubjects.push(sub.name);
        }
      }
    }

    const hasAnyMarks = weightedFull > 0;
    const hasFailed = !hasAnyMarks || failedSubjects.length > 0;
    const rawGpaNo4th =
      compulsoryCount > 0 ? Number((compulsoryGpSum / compulsoryCount).toFixed(2)) : 0;
    const rawFinalGpa =
      !hasFailed && compulsoryCount > 0
        ? Number(Math.min(5.0, (compulsoryGpSum + optionalBonus) / compulsoryCount).toFixed(2))
        : 0;

    return {
      ...st,
      termSnapshots,
      weightedObtained,
      weightedFull,
      weightedPercentage,
      weightedGpaWithout4th: hasFailed ? 0 : rawGpaNo4th,
      finalGPA: rawFinalGpa,
      letterGrade: gpaToLetterGrade(rawFinalGpa, hasFailed),
      hasFailed,
      failedCount: failedSubjects.length,
      failedSubjects,
      // fields for computeUnifiedMeritRanking
      gpaWithout4th: hasFailed ? 0 : rawGpaNo4th,
      totalObtained: weightedObtained,
      totalFull: weightedFull,
      obtainedPercentage: weightedPercentage,
    };
  });

  const { ranked } = computeUnifiedMeritRanking(unranked, {
    publishMaxFailCount: params.publishMaxFailCount ?? 0,
    tieBreaker: 'gpa_first',
  });

  let passedCount = 0;
  let failedCount = 0;
  const rows: CombinedExamStudentRow[] = ranked.map((r) => {
    if (!r.hasFailed && r.weightedFull > 0) passedCount++;
    else failedCount++;
    return {
      id: r.id,
      roll: r.roll,
      name: r.name,
      grade: r.grade,
      section: r.section,
      group: r.group,
      termSnapshots: r.termSnapshots,
      weightedObtained: r.weightedObtained,
      weightedFull: r.weightedFull,
      weightedPercentage: r.weightedPercentage,
      weightedGpaWithout4th: r.weightedGpaWithout4th,
      finalGPA: r.finalGPA,
      letterGrade: r.letterGrade,
      hasFailed: r.hasFailed,
      failedCount: r.failedCount,
      failedSubjects: r.failedSubjects,
      meritPosition: r.meritPosition,
      meritTier: r.meritTier,
    };
  });

  return { normalizedTerms, rows, passedCount, failedCount };
}

export function buildCombinedExamExcelRows(
  rows: CombinedExamStudentRow[],
  terms: NormalizedExamWeightTerm[],
): Array<Record<string, string | number>> {
  return rows.map((row, idx) => {
    const out: Record<string, string | number> = {
      ক্রম: idx + 1,
      মেধাক্রম: row.meritPosition ?? '-',
      রোল: row.roll,
      'শিক্ষার্থীর নাম': row.name,
    };
    terms.forEach((term, tIdx) => {
      const snap = row.termSnapshots[tIdx];
      out[`${term.examTitle} (${toBanglaDigits(term.weightPct)}%)`] = snap?.hasData
        ? `${snap.obtainedMarks} (GPA ${snap.gpa.toFixed(2)})`
        : '-';
    });
    out['সমন্বিত নম্বর'] = row.weightedObtained;
    out['শতকরা (%)'] = row.weightedPercentage;
    out['চূড়ান্ত GPA'] = row.finalGPA.toFixed(2);
    out['গ্রেড'] = row.letterGrade;
    out['ফলাফল'] = row.hasFailed
      ? `অকৃতকার্য (${row.failedCount})`
      : 'উত্তীর্ণ';
    return out;
  });
}
