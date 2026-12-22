import { getActiveCurriculumSubjects, DynamicClassSubject } from '@/lib/curriculumUtils';
import { getUniversalStudentMark } from '@/lib/markStorageUtils';
import type { MarkSpecialStatus } from '@/lib/markStatusUtils';
import {
  getReligionSubjectCode,
  getReligionSubjectDisplayName,
  getStudentReligion,
  isReligionSubject,
  ReligionType,
} from '@/lib/religionUtils';
import { auditTrailService } from './auditTrailService';
import { syncQueueService } from './syncQueueService';

export type PassEvaluationMode = 'curriculum' | 'total' | 'part_by_part';

export interface SubjectMarkEntry {
  subjectCode: string;
  subjectName: string;
  fullMarks: number;
  cq?: number;
  mcq?: number;
  practical?: number;
  ca?: number;
  totalMarks: number;
  cqStatus?: MarkSpecialStatus | null;
  mcqStatus?: MarkSpecialStatus | null;
  practicalStatus?: MarkSpecialStatus | null;
  caStatus?: MarkSpecialStatus | null;
  totalStatus?: MarkSpecialStatus | null;
  hasAbsent?: boolean;
  hasMissing?: boolean;
  letterGrade: string;
  gradePoint: number;
  hasMarks?: boolean;
  isPassed?: boolean;
  passModeApplied?: 'total' | 'part_by_part';
  failedComponents?: string[];
  isOptional?: boolean;
  isJointPass?: boolean;
  jointPairCode?: string;
  jointPairName?: string;
}

export interface StudentExamResult {
  examId: string;
  studentId: string;
  studentRoll: string;
  studentName: string;
  grade: string;
  branch: string;
  group: string;
  totalObtainedMarks: number;
  totalFullMarks: number;
  obtainedPercentage?: number;
  gpaWithout4th: number;
  bonusGP: number;
  gpa: number;
  letterGrade: string;
  isPassed: boolean;
  failedCount: number;
  failedSubjects: string[];
  absentSubjects?: string[];
  missingSubjects?: string[];
  hasAbsentMarks?: boolean;
  hasMissingMarks?: boolean;
  hasIncompleteMarks?: boolean;
  enteredSubjectsCount?: number;
  expectedSubjectsCount?: number;
  pendingSubjectNames?: string[];
  optionalSubjectName?: string;
  rank?: number;
  subjectMarks: Record<string, SubjectMarkEntry>;
  optionalSubjectMark?: SubjectMarkEntry;
}

/**
 * Resolve overall letter grade from GPA according to Bangladesh NCTB scale.
 */
export const gpaToLetterGrade = (gpa: number, hasFailed: boolean): string => {
  if (hasFailed) return 'F';
  if (gpa >= 5.0) return 'A+';
  if (gpa >= 4.0) return 'A';
  if (gpa >= 3.5) return 'A-';
  if (gpa >= 3.0) return 'B';
  if (gpa >= 2.0) return 'C';
  if (gpa >= 1.0) return 'D';
  return 'F';
};

/**
 * Standard NCTB Grading Scale calculation based on percentage obtained.
 */
export const calculateGradeAndPoint = (totalMarks: number, fullMarks: number = 100): { letterGrade: string; gradePoint: number } => {
  if (fullMarks <= 0) return { letterGrade: 'F', gradePoint: 0.0 };
  const percentage = Number(((totalMarks / fullMarks) * 100).toFixed(4));

  if (percentage >= 80) return { letterGrade: 'A+', gradePoint: 5.0 };
  if (percentage >= 70) return { letterGrade: 'A', gradePoint: 4.0 };
  if (percentage >= 60) return { letterGrade: 'A-', gradePoint: 3.5 };
  if (percentage >= 50) return { letterGrade: 'B', gradePoint: 3.0 };
  if (percentage >= 40) return { letterGrade: 'C', gradePoint: 2.0 };
  if (percentage >= 33) return { letterGrade: 'D', gradePoint: 1.0 };
  return { letterGrade: 'F', gradePoint: 0.0 };
};

/**
 * Determine whether a subject evaluates pass/fail cumulatively or per-component.
 * Any subject with multiple assessment components (e.g. CQ + MCQ, or + Practical/CA)
 * enforces component-wise (part_by_part) passing by default so failing CQ or MCQ fails the subject.
 */
export const resolveSubjectPassMode = (
  subject: Pick<DynamicClassSubject, 'passRules'> & Partial<Pick<DynamicClassSubject, 'cq' | 'mcq' | 'practical' | 'ca'>>,
  requestedMode: PassEvaluationMode = 'curriculum',
): 'total' | 'part_by_part' => {
  if (requestedMode === 'total') return 'total';
  if (requestedMode === 'part_by_part') return 'part_by_part';
  const rulesText = (subject.passRules || '').toLowerCase();
  if (rulesText.includes('পৃথক') || rulesText.includes('আলাদা') || rulesText.includes('part')) {
    return 'part_by_part';
  }
  const activeComponents = [subject.cq, subject.mcq, subject.practical, subject.ca].filter(
    (v) => Number(v) > 0,
  ).length;
  if (activeComponents > 1) {
    return 'part_by_part';
  }
  return 'total';
};

/**
 * Evaluate a single subject's grade & pass status supporting both cumulative (Total)
 * and component-wise (Part by Part) 33% pass rules.
 * Failing either CQ, MCQ, Practical, or CA independently results in Fail (F).
 */
export const evaluateSubjectGradeAndPass = (
  mark: {
    cq?: number;
    mcq?: number;
    practical?: number;
    ca?: number;
    total: number;
    cqStatus?: MarkSpecialStatus | null;
    mcqStatus?: MarkSpecialStatus | null;
    practicalStatus?: MarkSpecialStatus | null;
    caStatus?: MarkSpecialStatus | null;
    totalStatus?: MarkSpecialStatus | null;
    hasAbsent?: boolean;
    hasMissing?: boolean;
  },
  subject: Pick<DynamicClassSubject, 'fullMarks' | 'cq' | 'mcq' | 'practical' | 'ca' | 'passMarks' | 'passRules'>,
  passMode: PassEvaluationMode = 'curriculum',
): {
  letterGrade: string;
  gradePoint: number;
  isPassed: boolean;
  passModeApplied: 'total' | 'part_by_part';
  failedComponents: string[];
} => {
  const fullMarks = Number(subject.fullMarks) || 100;
  const base = calculateGradeAndPoint(mark.total, fullMarks);
  const appliedMode = resolveSubjectPassMode(subject, passMode);
  const failedComponents: string[] = [];

  const isMissingAny = Boolean(
    mark.hasMissing ||
      mark.cqStatus === 'M' ||
      mark.mcqStatus === 'M' ||
      mark.practicalStatus === 'M' ||
      mark.caStatus === 'M' ||
      mark.totalStatus === 'M',
  );
  if (isMissingAny) {
    failedComponents.push('খাতা মিসিং (M)');
  }

  if (appliedMode === 'part_by_part') {
    const cqFull = Number(subject.cq) || 0;
    const mcqFull = Number(subject.mcq) || 0;
    const prFull = Number(subject.practical) || 0;
    const caFull = Number(subject.ca) || 0;
    const cqObt = Number(mark.cq) || 0;
    const mcqObt = Number(mark.mcq) || 0;
    const prObt = Number(mark.practical) || 0;
    const caObt = Number(mark.ca) || 0;

    if (cqFull > 0) {
      const minCq = Math.round(cqFull * 0.33);
      if (cqObt < minCq) {
        failedComponents.push(
          mark.cqStatus ? `CQ (${mark.cqStatus})` : `CQ (${cqObt}/${minCq})`,
        );
      }
    }
    if (mcqFull > 0) {
      const minMcq = Math.round(mcqFull * 0.33);
      if (mcqObt < minMcq) {
        failedComponents.push(
          mark.mcqStatus ? `MCQ (${mark.mcqStatus})` : `MCQ (${mcqObt}/${minMcq})`,
        );
      }
    }
    if (prFull > 0) {
      const minPr = Math.round(prFull * 0.33);
      if (prObt < minPr) {
        failedComponents.push(
          mark.practicalStatus ? `Practical (${mark.practicalStatus})` : `Practical (${prObt}/${minPr})`,
        );
      }
    }
    if (caFull > 0) {
      const minCa = Math.round(caFull * 0.33);
      if (caObt < minCa) {
        failedComponents.push(
          mark.caStatus ? `CA (${mark.caStatus})` : `CA (${caObt}/${minCa})`,
        );
      }
    }
  }

  // Also enforce custom passMarks override if higher than standard 33%
  const customPassThreshold = Number(subject.passMarks) || 0;
  const failedTotal = base.gradePoint === 0 || (customPassThreshold > 0 && mark.total < customPassThreshold);

  if (failedTotal || failedComponents.length > 0) {
    return {
      letterGrade: 'F',
      gradePoint: 0.0,
      isPassed: false,
      passModeApplied: appliedMode,
      failedComponents,
    };
  }

  return {
    letterGrade: base.letterGrade,
    gradePoint: base.gradePoint,
    isPassed: true,
    passModeApplied: appliedMode,
    failedComponents: [],
  };
};

export interface JointPairCandidate {
  code: string;
  name: string;
  fullMarks?: number;
  passMarks?: number;
  isJointPass?: boolean;
  jointPairCode?: string;
}

const isBangla1st = (s: JointPairCandidate) => {
  const c = String(s.code || '').trim().toUpperCase();
  const n = String(s.name || '').toLowerCase();
  return (
    c === '101' ||
    c === 'BAN-101' ||
    /^BAN-[678]01$/.test(c) ||
    n.includes('বাংলা ১ম') ||
    n.includes('bangla 1st')
  );
};

const isBangla2nd = (s: JointPairCandidate) => {
  const c = String(s.code || '').trim().toUpperCase();
  const n = String(s.name || '').toLowerCase();
  return (
    c === '102' ||
    c === 'BAN-102' ||
    /^BAN-[678]02$/.test(c) ||
    n.includes('বাংলা ২য়') ||
    n.includes('বাংলা ২য়') ||
    n.includes('bangla 2nd')
  );
};

const isEnglish1st = (s: JointPairCandidate) => {
  const c = String(s.code || '').trim().toUpperCase();
  const n = String(s.name || '').toLowerCase();
  return (
    c === '107' ||
    c === 'ENG-107' ||
    /^ENG-[678]01$/.test(c) ||
    n.includes('ইংরেজি ১ম') ||
    n.includes('english 1st')
  );
};

const isEnglish2nd = (s: JointPairCandidate) => {
  const c = String(s.code || '').trim().toUpperCase();
  const n = String(s.name || '').toLowerCase();
  return (
    c === '108' ||
    c === 'ENG-108' ||
    /^ENG-[678]02$/.test(c) ||
    n.includes('ইংরেজি ২য়') ||
    n.includes('ইংরেজি ২য়') ||
    n.includes('english 2nd')
  );
};

/**
 * Order-independent joint subject pair matcher (supports Bangla 1st+2nd, English 1st+2nd,
 * and explicit `jointPairCode` metadata even if custom curriculums reorder subjects).
 * Always returns `[paper1st, paper2nd]` when available so Paper 1 stays primary.
 */
export function resolveJointPairMatch<T extends JointPairCandidate>(
  subjects: T[],
  currentIndex: number,
  processedCodes: Set<string>,
  processedNames: Set<string>,
): { primary: T; partner: T } | null {
  const current = subjects[currentIndex];
  if (!current) return null;

  const isCandidateUnused = (c: T, idx: number) =>
    idx !== currentIndex && !processedCodes.has(c.code) && !processedNames.has(c.name);

  let partner: T | undefined;

  if (current.jointPairCode) {
    const targetCode = String(current.jointPairCode).trim().toUpperCase();
    partner = subjects.find(
      (c, idx) =>
        isCandidateUnused(c, idx) &&
        (String(c.code || '').trim().toUpperCase() === targetCode ||
          String(c.jointPairCode || '').trim().toUpperCase() ===
            String(current.code || '').trim().toUpperCase()),
    );
  }

  if (!partner && isBangla1st(current)) {
    partner = subjects.find((c, idx) => isCandidateUnused(c, idx) && isBangla2nd(c));
  } else if (!partner && isBangla2nd(current)) {
    partner = subjects.find((c, idx) => isCandidateUnused(c, idx) && isBangla1st(c));
  } else if (!partner && isEnglish1st(current)) {
    partner = subjects.find((c, idx) => isCandidateUnused(c, idx) && isEnglish2nd(c));
  } else if (!partner && isEnglish2nd(current)) {
    partner = subjects.find((c, idx) => isCandidateUnused(c, idx) && isEnglish1st(c));
  } else if (!partner && current.isJointPass) {
    const pfx = String(current.code || '').slice(0, 3).toUpperCase();
    if (pfx === 'BAN' || pfx === 'ENG') {
      partner = subjects.find(
        (c, idx) =>
          isCandidateUnused(c, idx) &&
          Boolean(c.isJointPass) &&
          String(c.code || '').toUpperCase().startsWith(pfx),
      );
    }
  }

  if (!partner) return null;

  const currentIsSecond = isBangla2nd(current) || isEnglish2nd(current);
  const partnerIsFirst = isBangla1st(partner) || isEnglish1st(partner);
  if (currentIsSecond && partnerIsFirst) {
    return { primary: partner, partner: current };
  }
  return { primary: current, partner };
}

/** Computes combined pass marks for a joint pair (e.g. 33+33=66 for 200 marks, 33+17=50 for 150 marks). */
export function computeJointPassMarks(primary: JointPairCandidate, partner: JointPairCandidate): number {
  const pPass = Number(primary.passMarks) || Math.round((Number(primary.fullMarks) || 100) * 0.33);
  const sPass = Number(partner.passMarks) || Math.round((Number(partner.fullMarks) || 100) * 0.33);
  return pPass + sPass;
}

export const resultService = {
  /**
   * Universal NCTB Exam Result Calculator
   * Accurately supports:
   * 1. 50/75/100 Mark subjects dynamically
   * 2. Joint-pass pairing (Bangla 1st+2nd, English 1st+2nd)
   * 3. 4th Optional subject bonus points (GP > 2.00)
   * 4. Student religion filtering
   */
  calculateStudentResult: (params: {
    examId: string;
    student: {
      id: string;
      roll: string;
      name: string;
      grade?: string;
      gradeBn?: string;
      section?: string;
      branch?: string;
      group?: string;
      optionalSubject?: string;
      religion?: string;
    };
    grade: string;
    branch: string;
    group?: string;
    passMode?: PassEvaluationMode;
    customSubjects?: DynamicClassSubject[];
  }): StudentExamResult | null => {
    const {
      examId,
      student,
      grade,
      branch,
      passMode = 'curriculum',
      customSubjects,
    } = params;
    const isClass9or10 = grade === '9th' || grade === '10th';
    const effectiveGroup = isClass9or10 ? (student.group || params.group || 'বিজ্ঞান') : 'সাধারণ';
    const studentRel = getStudentReligion(student);

    // Get NCTB / dynamic configured subjects for this grade & group
    const configuredSubjects =
      customSubjects && customSubjects.length > 0
        ? customSubjects
        : getActiveCurriculumSubjects(grade, effectiveGroup, student.optionalSubject, studentRel);
    if (!configuredSubjects || configuredSubjects.length === 0) {
      return null;
    }

    const subjectMarks: Record<string, SubjectMarkEntry> = {};
    let totalObtained = 0;
    let totalFull = 0;
    let mainGPPoints = 0;
    let mainUnitsCount = 0;
    let failedCount = 0;
    let enteredSubjectsCount = 0;
    let expectedSubjectsCount = 0;
    const failedSubjects: string[] = [];
    const absentSubjects: string[] = [];
    const missingSubjects: string[] = [];
    const pendingSubjectNames: string[] = [];

    const processedCodes = new Set<string>();
    const processedNames = new Set<string>();
    let hasReligionProcessed = false;

    // ─── 4TH / OPTIONAL SUBJECT RESOLUTION PER STUDENT ───
    const rawOpt =
      student.optionalSubject &&
      student.optionalSubject !== 'None' &&
      student.optionalSubject !== 'নাই'
        ? student.optionalSubject.trim()
        : '';

    let effectiveOptName = rawOpt;
    if (!effectiveOptName && isClass9or10) {
      effectiveOptName = effectiveGroup === 'বিজ্ঞান' ? 'উচ্চতর গণিত' : 'কৃষি শিক্ষা';
    } else if (!effectiveOptName && (grade === '8th' || grade === '7th' || grade === '6th')) {
      effectiveOptName = '';
    }

    const OPTIONAL_KEYWORDS = ['কৃষি', 'গার্হস্থ্য', 'উচ্চতর গণিত', 'কম্পিউটার শিক্ষা', 'agriculture', 'home science', 'higher math'];
    const OPTIONAL_CODE_PREFIXES = ['AGR', 'HMS', 'HMT', 'CMP'];
    const OPTIONAL_NCTB_CODES = ['126', '134', '151'];

    const isDefaultOptionalSlot = (s: DynamicClassSubject) =>
      s.category === '৪র্থ বিষয়' ||
      s.category === 'ঐচ্ছিক' ||
      OPTIONAL_KEYWORDS.some((kw) => (s.name || '').toLowerCase().includes(kw)) ||
      OPTIONAL_CODE_PREFIXES.some((pfx) => (s.code || '').startsWith(pfx)) ||
      OPTIONAL_NCTB_CODES.includes(String(s.code || '').trim());

    // Match student's designated optional subject cleanly
    const isSubjectMatchingOpt = (s: DynamicClassSubject) => {
      if (!effectiveOptName) return false;
      const sName = (s.name || '').trim();
      const sCode = (s.code || '').trim();
      const cleanOpt = effectiveOptName.trim();
      const cleanOptLower = cleanOpt.toLowerCase();
      return (
        sName === cleanOpt ||
        sName.includes(cleanOpt) ||
        cleanOpt.includes(sName) ||
        sCode === cleanOpt ||
        (cleanOpt.includes('উচ্চতর গণিত') && (sCode === '126' || sCode.startsWith('HMT'))) ||
        (cleanOpt.includes('কৃষি') && (sCode === '134' || sCode.startsWith('AGR'))) ||
        (cleanOpt.includes('জীববিজ্ঞান') && (sCode === '138' || sCode.startsWith('BIO'))) ||
        (cleanOpt.includes('গার্হস্থ্য') && (sCode === '151' || sCode.startsWith('HMS'))) ||
        ((cleanOpt.includes('অর্থনীতি') || cleanOptLower.includes('economics')) &&
          (sCode === '141' || sCode.startsWith('ECO')))
      );
    };

    // Compulsory subjects exclude both student's optional subject and generic 4th-subject curriculum slots
    const compulsorySubjects = configuredSubjects.filter(
      (s) => !isSubjectMatchingOpt(s) && !(isDefaultOptionalSlot(s) && rawOpt !== 'নাই' && rawOpt !== 'None'),
    );

    const curriculumOptSubject = configuredSubjects.find(
      (s) => isSubjectMatchingOpt(s) || (effectiveOptName && isDefaultOptionalSlot(s)),
    );

    for (let i = 0; i < compulsorySubjects.length; i++) {
      const sub = compulsorySubjects[i];
      if (processedCodes.has(sub.code) || processedNames.has(sub.name)) continue;

      const isRel = isReligionSubject(`${sub.code} ${sub.name}`);
      if (isRel) {
        if (hasReligionProcessed) continue;
        hasReligionProcessed = true;
      }

      // Order-independent Joint Pass Pair lookup (Bangla 1st+2nd, English 1st+2nd, or jointPairCode)
      const jointMatch = resolveJointPairMatch(compulsorySubjects, i, processedCodes, processedNames);

      if (jointMatch) {
        const primarySub = jointMatch.primary;
        const partnerSub = jointMatch.partner;

        const mark1 = getUniversalStudentMark({
          exam: examId,
          grade,
          branch,
          group: effectiveGroup,
          subjectCodeOrName: primarySub.code || primarySub.name,
          studentRoll: student.roll,
          studentId: student.id,
          studentName: student.name,
          religion: studentRel,
        });

        const mark2 = getUniversalStudentMark({
          exam: examId,
          grade,
          branch,
          group: effectiveGroup,
          subjectCodeOrName: partnerSub.code || partnerSub.name,
          studentRoll: student.roll,
          studentId: student.id,
          studentName: student.name,
          religion: studentRel,
        });

        expectedSubjectsCount += 2;
        if (mark1.hasMarks) enteredSubjectsCount += 1;
        else pendingSubjectNames.push(primarySub.name);

        if (mark2.hasMarks) enteredSubjectsCount += 1;
        else pendingSubjectNames.push(partnerSub.name);

        if (mark1.hasAbsent) absentSubjects.push(primarySub.name);
        if (mark1.hasMissing) missingSubjects.push(primarySub.name);
        if (mark2.hasAbsent) absentSubjects.push(partnerSub.name);
        if (mark2.hasMissing) missingSubjects.push(partnerSub.name);

        const jointTotal = mark1.total + mark2.total;
        const jointFull = (primarySub.fullMarks || 100) + (partnerSub.fullMarks || 100);
        const evalRes = evaluateSubjectGradeAndPass(
          {
            cq: mark1.cq + mark2.cq,
            mcq: mark1.mcq + mark2.mcq,
            practical: mark1.practical + mark2.practical,
            ca: mark1.ca + mark2.ca,
            total: jointTotal,
            hasMissing: Boolean(mark1.hasMissing || mark2.hasMissing),
          },
          {
            fullMarks: jointFull,
            cq: (Number(primarySub.cq) || 0) + (Number(partnerSub.cq) || 0),
            mcq: (Number(primarySub.mcq) || 0) + (Number(partnerSub.mcq) || 0),
            practical: (Number(primarySub.practical) || 0) + (Number(partnerSub.practical) || 0),
            ca: (Number(primarySub.ca) || 0) + (Number(partnerSub.ca) || 0),
            passMarks: computeJointPassMarks(primarySub, partnerSub),
            passRules: primarySub.passRules || partnerSub.passRules,
          },
          passMode,
        );

        if (!evalRes.isPassed) {
          failedCount++;
          failedSubjects.push(`${primarySub.name} + ${partnerSub.name}`);
        }

        subjectMarks[primarySub.code] = {
          subjectCode: primarySub.code,
          subjectName: primarySub.name,
          fullMarks: primarySub.fullMarks || 100,
          cq: mark1.cq,
          mcq: mark1.mcq,
          practical: mark1.practical,
          ca: mark1.ca,
          totalMarks: mark1.total,
          cqStatus: mark1.cqStatus,
          mcqStatus: mark1.mcqStatus,
          practicalStatus: mark1.practicalStatus,
          caStatus: mark1.caStatus,
          totalStatus: mark1.totalStatus,
          hasAbsent: mark1.hasAbsent,
          hasMissing: mark1.hasMissing,
          letterGrade: evalRes.letterGrade,
          gradePoint: evalRes.gradePoint,
          hasMarks: mark1.hasMarks,
          isPassed: evalRes.isPassed,
          passModeApplied: evalRes.passModeApplied,
          failedComponents: evalRes.failedComponents,
          isJointPass: true,
          jointPairCode: partnerSub.code,
          jointPairName: partnerSub.name,
        };

        subjectMarks[partnerSub.code] = {
          subjectCode: partnerSub.code,
          subjectName: partnerSub.name,
          fullMarks: partnerSub.fullMarks || 100,
          cq: mark2.cq,
          mcq: mark2.mcq,
          practical: mark2.practical,
          ca: mark2.ca,
          totalMarks: mark2.total,
          cqStatus: mark2.cqStatus,
          mcqStatus: mark2.mcqStatus,
          practicalStatus: mark2.practicalStatus,
          caStatus: mark2.caStatus,
          totalStatus: mark2.totalStatus,
          hasAbsent: mark2.hasAbsent,
          hasMissing: mark2.hasMissing,
          letterGrade: evalRes.letterGrade,
          gradePoint: evalRes.gradePoint,
          hasMarks: mark2.hasMarks,
          isPassed: evalRes.isPassed,
          passModeApplied: evalRes.passModeApplied,
          failedComponents: evalRes.failedComponents,
          isJointPass: true,
          jointPairCode: primarySub.code,
          jointPairName: primarySub.name,
        };

        totalObtained += jointTotal;
        totalFull += jointFull;
        mainGPPoints += evalRes.gradePoint;
        mainUnitsCount += 1;

        processedCodes.add(primarySub.code);
        processedCodes.add(partnerSub.code);
        processedNames.add(primarySub.name);
        processedNames.add(partnerSub.name);
      } else {
        const mark = getUniversalStudentMark({
          exam: examId,
          grade,
          branch,
          group: effectiveGroup,
          subjectCodeOrName: sub.code || sub.name,
          studentRoll: student.roll,
          studentId: student.id,
          studentName: student.name,
          religion: studentRel,
        });

        expectedSubjectsCount += 1;
        if (mark.hasMarks) enteredSubjectsCount += 1;
        else pendingSubjectNames.push(sub.name);

        const fullMarks = sub.fullMarks || 100;
        const evalRes = evaluateSubjectGradeAndPass(mark, sub, passMode);

        const outCode = isRel ? getReligionSubjectCode(studentRel) : sub.code;
        const outName = isRel ? getReligionSubjectDisplayName(studentRel) : sub.name;

        if (mark.hasAbsent) absentSubjects.push(outName);
        if (mark.hasMissing) missingSubjects.push(outName);

        if (!evalRes.isPassed) {
          failedCount++;
          failedSubjects.push(outName);
        }

        subjectMarks[outCode] = {
          subjectCode: outCode,
          subjectName: outName,
          fullMarks,
          cq: mark.cq,
          mcq: mark.mcq,
          practical: mark.practical,
          ca: mark.ca,
          totalMarks: mark.total,
          cqStatus: mark.cqStatus,
          mcqStatus: mark.mcqStatus,
          practicalStatus: mark.practicalStatus,
          caStatus: mark.caStatus,
          totalStatus: mark.totalStatus,
          hasAbsent: mark.hasAbsent,
          hasMissing: mark.hasMissing,
          letterGrade: evalRes.letterGrade,
          gradePoint: evalRes.gradePoint,
          hasMarks: mark.hasMarks,
          isPassed: evalRes.isPassed,
          passModeApplied: evalRes.passModeApplied,
          failedComponents: evalRes.failedComponents,
        };

        totalObtained += mark.total;
        totalFull += fullMarks;
        mainGPPoints += evalRes.gradePoint;
        mainUnitsCount += 1;

        processedCodes.add(sub.code);
        processedNames.add(sub.name);
      }
    }

    // ─── 4TH / OPTIONAL SUBJECT BONUS (NCTB GP > 2.00 Rule) ───
    let bonusGP = 0;
    let optionalSubjectMark: SubjectMarkEntry | undefined;

    // Only evaluate an optional 4th subject when it actually exists in this grade's active curriculum
    if (effectiveOptName && curriculumOptSubject) {
      const optRetrieved = getUniversalStudentMark({
        exam: examId,
        grade,
        branch,
        group: effectiveGroup,
        subjectCodeOrName: curriculumOptSubject.code || effectiveOptName,
        studentRoll: student.roll,
        studentId: student.id,
        studentName: student.name,
        religion: studentRel,
      });

      const hasValidOptMarks =
        optRetrieved.hasMarks &&
        (optRetrieved.total > 0 ||
          optRetrieved.cq > 0 ||
          optRetrieved.mcq > 0 ||
          optRetrieved.practical > 0 ||
          Boolean(optRetrieved.hasAbsent) ||
          Boolean(optRetrieved.hasMissing));
      // For Classes 6–8, omit unentered optional subjects completely so Agriculture never shows F
      if (isClass9or10 || hasValidOptMarks) {
        if (optRetrieved.hasAbsent) absentSubjects.push(effectiveOptName);
        if (optRetrieved.hasMissing) missingSubjects.push(effectiveOptName);

        const optFullMarks = curriculumOptSubject.fullMarks || 100;
        const optEval = evaluateSubjectGradeAndPass(
          optRetrieved,
          curriculumOptSubject,
          passMode,
        );
        bonusGP = Math.max(0, Number((optEval.gradePoint - 2.00).toFixed(2)));

        optionalSubjectMark = {
          subjectCode: curriculumOptSubject.code || 'OPT-4TH',
          subjectName: effectiveOptName,
          fullMarks: optFullMarks,
          cq: optRetrieved.cq,
          mcq: optRetrieved.mcq,
          practical: optRetrieved.practical,
          ca: optRetrieved.ca,
          totalMarks: optRetrieved.total,
          cqStatus: optRetrieved.cqStatus,
          mcqStatus: optRetrieved.mcqStatus,
          practicalStatus: optRetrieved.practicalStatus,
          caStatus: optRetrieved.caStatus,
          totalStatus: optRetrieved.totalStatus,
          hasAbsent: optRetrieved.hasAbsent,
          hasMissing: optRetrieved.hasMissing,
          letterGrade: optEval.letterGrade,
          gradePoint: optEval.gradePoint,
          hasMarks: optRetrieved.hasMarks,
          isPassed: optEval.isPassed,
          passModeApplied: optEval.passModeApplied,
          failedComponents: optEval.failedComponents,
          isOptional: true,
        };

        totalObtained += optRetrieved.total;
        totalFull += optFullMarks;
      }
    }

    const hasFailed = failedCount > 0;
    const gpaWithout4th = hasFailed || mainUnitsCount === 0 ? 0.0 : Number((mainGPPoints / mainUnitsCount).toFixed(2));
    const finalGPA = hasFailed || mainUnitsCount === 0
      ? 0.0
      : Math.min(5.00, Number(((mainGPPoints + bonusGP) / mainUnitsCount).toFixed(2)));

    const overallGrade = gpaToLetterGrade(finalGPA, hasFailed);
    const obtainedPercentage = totalFull > 0 ? Number(((totalObtained / totalFull) * 100).toFixed(2)) : 0;

    return {
      examId,
      studentId: student.id,
      studentRoll: student.roll,
      studentName: student.name,
      grade,
      branch,
      group: effectiveGroup,
      totalObtainedMarks: totalObtained,
      totalFullMarks: totalFull,
      obtainedPercentage,
      gpaWithout4th,
      bonusGP,
      gpa: finalGPA,
      letterGrade: overallGrade,
      isPassed: !hasFailed,
      failedCount,
      failedSubjects,
      absentSubjects,
      missingSubjects,
      hasAbsentMarks: absentSubjects.length > 0,
      hasMissingMarks: missingSubjects.length > 0,
      hasIncompleteMarks: pendingSubjectNames.length > 0,
      enteredSubjectsCount,
      expectedSubjectsCount,
      pendingSubjectNames,
      optionalSubjectName: effectiveOptName || undefined,
      subjectMarks,
      optionalSubjectMark,
    };
  },

  /**
   * Backwards compatible legacy resolver
   */
  getResult: (examId: string, studentId: string): StudentExamResult | null => {
    if (typeof window === 'undefined') return null;

    try {
      const storedStudents = localStorage.getItem('sms_students');
      if (storedStudents) {
        const students = JSON.parse(storedStudents);
        const st = students.find((s: any) => s.id === studentId || s.roll === studentId);
        if (st) {
          return resultService.calculateStudentResult({
            examId,
            student: st,
            grade: st.grade || '8th',
            branch: st.section || st.branch || 'A',
            group: st.group || 'সাধারণ'
          });
        }
      }
    } catch (e) {
      console.error('Error in resultService.getResult', e);
    }
    return null;
  },

  /**
   * Save Subject Marks locally & enqueue for offline synchronization
   */
  saveSubjectMarks: (params: {
    examId: string;
    grade: string;
    branch: string;
    group: string;
    subjectName: string;
    subjectCode?: string;
    marks: Array<{
      id?: string;
      studentId?: string;
      roll: string;
      name: string;
      written?: number;
      cq?: number;
      mcq?: number;
      practical?: number;
      ca?: number;
      total: number;
    }>;
    performedBy?: string;
  }): boolean => {
    if (typeof window === 'undefined') return false;
    const { examId, grade, branch, group, subjectName, subjectCode, marks, performedBy } = params;
    const jsonVal = JSON.stringify(marks);

    // Save to primary and normalized storage keys
    const primaryKey = `sms_marks_${examId}_${grade}_${branch}_${group}_${subjectName}`;
    localStorage.setItem(primaryKey, jsonVal);
    const syncedKeys = [primaryKey];
    if (subjectCode && subjectCode !== subjectName) {
      const altKey = `sms_marks_${examId}_${grade}_${branch}_${group}_${subjectCode}`;
      localStorage.setItem(altKey, jsonVal);
      syncedKeys.push(altKey);
    }

    // Immediate Cloud Firestore sync for exam marks
    import('./firebaseSyncService')
      .then(({ firebaseSyncService }) => firebaseSyncService.syncMarksKeysToCloud(syncedKeys).catch(() => {}))
      .catch(() => {});

    // Audit trail log
    auditTrailService.addLog({
      action: 'UPDATE_EXAM_MARKS',
      category: 'MARKS',
      details: `শ্রেণি ${grade} (${branch}) এর বিষয় '${subjectName}' এর নম্বর সংরক্ষণ করা হয়েছে (${marks.length} জন শিক্ষার্থী)`,
      performedBy: performedBy || 'সফটওয়্যার',
      status: 'SUCCESS'
    });

    // Enqueue exam mark batch for offline sync
    const markEntityId = `${examId}-${grade}-${branch}-${subjectCode || subjectName}`;
    syncQueueService.enqueue('exam_mark', markEntityId, 'UPDATE', {
      examId,
      grade,
      branch,
      group,
      subjectName,
      subjectCode,
      marksCount: marks.length,
      marks
    }).catch(() => {});

    return true;
  }
};
