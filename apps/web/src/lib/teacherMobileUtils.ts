import { studentService } from '@/services/studentService';
import { UserSession } from '@/services/teacherAuthService';
import { SubjectAssignment, teacherRBACService } from '@/services/teacherRBACService';
import { attendanceService, StudentAttendanceRecord } from '@/services/attendanceService';
import { auditTrailService } from '@/services/auditTrailService';
import { syncQueueService } from '@/services/syncQueueService';
import { getActiveCurriculumSubjects } from '@/lib/curriculumUtils';
import { getAllSubjectAliases } from '@/lib/markStorageUtils';
import {
  type MarkSpecialStatus,
  normalizeMarkSpecialStatus,
  summarizeSubjectComponentStatuses,
} from '@/lib/markStatusUtils';
import {
  candidateMarkKeys,
  canonicalMarkKeysForSubject,
  mergeMarkRows,
  writeCanonicalSubjectMarksToStorage,
} from '@/lib/markSyncUtils';
import {
  filterStudentsBySubjectReligion,
  getReligionSubjectCode,
  getReligionSubjectDisplayName,
  getStudentReligion,
  getSubjectReligion,
  isReligionSubject,
  ReligionType,
} from '@/lib/religionUtils';

export const STANDARD_EXAMS: readonly string[] = [
  'অর্ধ-বার্ষিক পরীক্ষা ২০২৬',
  'বার্ষিক পরীক্ষা ২০২৬',
  'এসএসসি প্রাক-নির্বাচনী ২০২৬',
  '১ম টিউটোরিয়াল পরীক্ষা ২০২৬',
];

export type MarkInputField = 'written' | 'mcq' | 'practical';

const autoAuditThrottleMap = new Map<string, number>();
const AUTO_AUDIT_THROTTLE_MS = 30_000;

/** Returns exams configured in sms_exam_setup (active/default exam first); falls back to STANDARD_EXAMS only when setup is empty. */
export function getAvailableExamNames(): string[] {
  const activeOrdered: string[] = [];
  const inactiveOrdered: string[] = [];
  const pushUnique = (target: string[], name?: unknown, front = false) => {
    const clean = typeof name === 'string' ? name.trim() : '';
    if (!clean) return;
    if (activeOrdered.includes(clean) || inactiveOrdered.includes(clean)) return;
    if (front) {
      target.unshift(clean);
    } else {
      target.push(clean);
    }
  };

  if (typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem('sms_exam_setup');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          parsed.forEach((item: any) => {
            const title = typeof item === 'string' ? item : item?.title || item?.name;
            if (item && typeof item === 'object' && item.isActive === false) {
              pushUnique(inactiveOrdered, title);
            } else if (item && typeof item === 'object' && item.isDefault) {
              pushUnique(activeOrdered, title, true);
            } else {
              pushUnique(activeOrdered, title);
            }
          });
        } else if (parsed && typeof parsed === 'object') {
          if (parsed.activeExam) pushUnique(activeOrdered, parsed.activeExam, true);
          if (Array.isArray(parsed.exams)) {
            parsed.exams.forEach((item: any) => {
              const title = typeof item === 'string' ? item : item?.name || item?.title;
              if (item && typeof item === 'object' && item.isActive === false) {
                pushUnique(inactiveOrdered, title);
              } else if (item && typeof item === 'object' && item.isDefault) {
                pushUnique(activeOrdered, title, true);
              } else {
                pushUnique(activeOrdered, title);
              }
            });
          }
        }
      }
    } catch {
      // Ignore malformed exam setup
    }
  }

  const configured = [...activeOrdered, ...inactiveOrdered];
  if (configured.length > 0) {
    return configured;
  }

  return [...STANDARD_EXAMS];
}

/** Computes the next logical cell key (`studentId:field`) for keyboard/keypad auto-advance during rapid marks entry. */
export function getNextMarkInputKey(
  rowIds: string[],
  currentStudentId: string,
  currentField: MarkInputField,
  limits: Pick<SubjectMarksLimits, 'hasMcq' | 'hasPractical'>
): string | null {
  const fields: MarkInputField[] = ['written'];
  if (limits.hasMcq) fields.push('mcq');
  if (limits.hasPractical) fields.push('practical');

  const fieldIdx = fields.indexOf(currentField);
  if (fieldIdx >= 0 && fieldIdx + 1 < fields.length) {
    return `${currentStudentId}:${fields[fieldIdx + 1]}`;
  }

  const rowIdx = rowIds.indexOf(currentStudentId);
  if (rowIdx >= 0 && rowIdx + 1 < rowIds.length) {
    return `${rowIds[rowIdx + 1]}:written`;
  }

  return null;
}

export type GroupKey = 'science' | 'humanities' | 'commerce';

export interface MobileMarkRow {
  id: string;
  roll: string;
  name: string;
  religion: ReligionType;
  written: number;
  mcq: number;
  practical: number;
  total: number;
  writtenStatus?: MarkSpecialStatus;
  mcqStatus?: MarkSpecialStatus;
  practicalStatus?: MarkSpecialStatus;
  totalStatus?: MarkSpecialStatus;
}

export interface SubjectMarksLimits {
  writtenMax: number;
  hasMcq: boolean;
  mcqMax: number;
  hasPractical: boolean;
  practicalMax: number;
  fullMarks: number;
}

export function resolveSubjectMarksConfig(
  subjectName: string,
  grade: string,
  group: GroupKey = 'science',
): SubjectMarksLimits {
  const configured = getActiveCurriculumSubjects(grade, group);
  const found =
    configured.find(
      (s) => s.name === subjectName || s.code === subjectName,
    ) ||
    (isReligionSubject(subjectName)
      ? configured.find((s) => isReligionSubject(`${s.code} ${s.name}`))
      : undefined);
  if (found) {
    const writtenMax = found.cq !== undefined ? found.cq : 70;
    const mcqMax = found.mcq || 0;
    const practicalMax = found.practical || found.ca || 0;
    return {
      writtenMax,
      hasMcq: mcqMax > 0,
      mcqMax,
      hasPractical: practicalMax > 0,
      practicalMax,
      fullMarks: writtenMax + mcqMax + practicalMax,
    };
  }

  if (subjectName.includes('ইংরেজি ১ম')) {
    return { writtenMax: 100, hasMcq: false, mcqMax: 0, hasPractical: false, practicalMax: 0, fullMarks: 100 };
  }
  if (subjectName.includes('ইংরেজি ২য়') || subjectName.includes('ইংরেজি ২য়')) {
    return { writtenMax: 50, hasMcq: false, mcqMax: 0, hasPractical: false, practicalMax: 0, fullMarks: 50 };
  }
  if (subjectName.includes('ডিজিটাল') || subjectName.includes('ICT') || subjectName.includes('তথ্য ও যোগাযোগ')) {
    return { writtenMax: 25, hasMcq: false, mcqMax: 0, hasPractical: true, practicalMax: 25, fullMarks: 50 };
  }
  if (
    subjectName.includes('পদার্থ') ||
    subjectName.includes('রসায়ন') ||
    subjectName.includes('রসায়ন') ||
    subjectName.includes('জীববিজ্ঞান') ||
    subjectName.includes('উচ্চতর')
  ) {
    return { writtenMax: 50, hasMcq: true, mcqMax: 25, hasPractical: true, practicalMax: 25, fullMarks: 100 };
  }

  return { writtenMax: 70, hasMcq: true, mcqMax: 30, hasPractical: false, practicalMax: 0, fullMarks: 100 };
}

export function groupKeyToBn(group: GroupKey): string {
  if (group === 'science') return 'বিজ্ঞান';
  if (group === 'humanities') return 'মানবিক';
  return 'ব্যবসায় শিক্ষা';
}

export function groupKeyToBranch(group: GroupKey): string {
  if (group === 'science') return 'Science';
  if (group === 'humanities') return 'Humanities';
  return 'Commerce';
}

export function parseClassTeacherClassId(rawClassId: string): { grade: string; branch: string } {
  const parts = String(rawClassId || '').split(/\s*-\s*/).filter(Boolean);
  const rawGrade = (parts[0] || '6th').trim();
  const rawBranch = (parts[1] || '').trim();
  const is9or10 = rawGrade === '9th' || rawGrade === '10th';

  let branch = rawBranch;
  if (is9or10) {
    const low = rawBranch.toLowerCase();
    if (low.includes('science') || low.includes('বিজ্ঞান') || low === 'a') branch = 'Science';
    else if (low.includes('humanities') || low.includes('মানবিক') || low === 'b') branch = 'Humanities';
    else if (low.includes('commerce') || low.includes('ব্যবসায়') || low.includes('ব্যবসায়') || low === 'c') branch = 'Commerce';
    else branch = rawBranch || 'Science';
  } else {
    const upper = rawBranch.toUpperCase();
    if (upper === 'A' || rawBranch.includes('ক')) branch = 'A';
    else if (upper === 'B' || rawBranch.includes('খ')) branch = 'B';
    else if (upper === 'C' || rawBranch.includes('গ')) branch = 'C';
    else branch = rawBranch || 'A';
  }

  return { grade: rawGrade, branch };
}

export function loadMobileMarkRows(params: {
  exam: string;
  grade: string;
  branch: string;
  group: GroupKey;
  subject: string;
}): { rows: MobileMarkRow[]; limits: SubjectMarksLimits } {
  const { exam, grade, branch, group, subject } = params;
  const limits = resolveSubjectMarksConfig(subject, grade, group);
  const is9or10 = grade === '9th' || grade === '10th';
  const effectiveBranch = is9or10 ? groupKeyToBranch(group) : branch;
  const targetGroupBn = is9or10 ? groupKeyToBn(group) : 'সাধারণ';

  let rawStudents = studentService.getStudentsByFilter(grade, effectiveBranch, targetGroupBn);
  rawStudents = filterStudentsBySubjectReligion(rawStudents, subject);

  const savedMap: Record<string, MobileMarkRow> = {};
  if (typeof window !== 'undefined') {
    const configuredSubjectsList = getActiveCurriculumSubjects(grade, group);
    const currSubObj = configuredSubjectsList.find((s) => s.name === subject || s.code === subject);
    const aliases = getAllSubjectAliases(subject);
    const allIdents = Array.from(
      new Set([
        subject,
        currSubObj?.code || subject,
        currSubObj?.name || subject,
        ...aliases.names,
        ...aliases.codes,
      ]),
    ).filter(Boolean);
    const candidateKeys = candidateMarkKeys(exam, grade, effectiveBranch, group, allIdents);
    const lists: MobileMarkRow[][] = [];
    for (const key of candidateKeys) {
      const saved = localStorage.getItem(key);
      if (!saved) continue;
      try {
        const parsed: MobileMarkRow[] = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          lists.push(parsed);
        }
      } catch {
        // Ignore malformed local entry
      }
    }
    const merged = mergeMarkRows(lists);
    merged.forEach((row, key) => {
      savedMap[key] = row;
    });
  }

  const rows: MobileMarkRow[] = rawStudents
    .sort((a, b) => (parseInt(String(a.roll), 10) || 999) - (parseInt(String(b.roll), 10) || 999))
    .map((s) => {
      const savedSt = (savedMap[s.roll] || savedMap[s.id]) as (MobileMarkRow & Record<string, unknown>) | undefined;
      const savedTotStatus = normalizeMarkSpecialStatus(
        savedSt?.totalStatus ?? (typeof savedSt?.total === 'string' ? savedSt.total : null),
      );
      const rawWrittenStatus = normalizeMarkSpecialStatus(
        savedSt?.writtenStatus ?? savedSt?.cqStatus ?? (typeof savedSt?.written === 'string' ? savedSt.written : null),
      );
      const rawMcqStatus = limits.hasMcq
        ? normalizeMarkSpecialStatus(savedSt?.mcqStatus ?? (typeof savedSt?.mcq === 'string' ? savedSt.mcq : null))
        : null;
      const rawPrStatus = limits.hasPractical
        ? normalizeMarkSpecialStatus(savedSt?.practicalStatus ?? (typeof savedSt?.practical === 'string' ? savedSt.practical : null))
        : null;

      const numWritten = Number(savedSt?.written) || 0;
      const numMcq = Number(savedSt?.mcq) || 0;
      const numPr = Number(savedSt?.practical) || 0;
      const allZero = numWritten === 0 && numMcq === 0 && numPr === 0;

      const writtenStatus = rawWrittenStatus || (limits.writtenMax > 0 && allZero ? savedTotStatus : null);
      const mcqStatus = rawMcqStatus || (limits.hasMcq && allZero ? savedTotStatus : null);
      const practicalStatus = rawPrStatus || (limits.hasPractical && allZero ? savedTotStatus : null);

      const written = writtenStatus ? 0 : Math.min(limits.writtenMax, Math.max(0, numWritten));
      const mcq = !limits.hasMcq || mcqStatus ? 0 : Math.min(limits.mcqMax, Math.max(0, numMcq));
      const practical = !limits.hasPractical || practicalStatus ? 0 : Math.min(limits.practicalMax, Math.max(0, numPr));
      const total = written + mcq + practical;
      const summary = summarizeSubjectComponentStatuses(
        [
          { enabled: limits.writtenMax > 0, status: writtenStatus, numeric: written },
          { enabled: limits.hasMcq, status: mcqStatus, numeric: mcq },
          { enabled: limits.hasPractical, status: practicalStatus, numeric: practical },
        ],
        savedTotStatus,
      );

      return {
        id: s.id,
        roll: String(s.roll),
        name: s.name,
        religion: getStudentReligion(s),
        written,
        mcq,
        practical,
        total,
        ...(writtenStatus ? { writtenStatus } : {}),
        ...(mcqStatus ? { mcqStatus } : {}),
        ...(practicalStatus ? { practicalStatus } : {}),
        ...(summary.totalStatus ? { totalStatus: summary.totalStatus } : {}),
      };
    });

  return { rows, limits };
}

export function saveTeacherSubjectMarks(params: {
  session: UserSession | null;
  exam: string;
  grade: string;
  branch: string;
  group: GroupKey;
  subject: string;
  rows: MobileMarkRow[];
  mode?: 'auto' | 'manual';
  skipCloudSync?: boolean;
}): {
  success: boolean;
  message: string;
  savedKeys: string[];
  normalizedRows: MobileMarkRow[];
  savedTimeBn?: string;
} {
  const { session, exam, grade, branch, group, subject, rows, mode = 'manual', skipCloudSync = false } = params;

  if (!session || (session.role !== 'admin' && session.role !== 'super_admin' && session.role !== 'teacher')) {
    return {
      success: false,
      message: 'অনুগ্রহ করে আগে শিক্ষক বা অ্যাডমিন অ্যাকাউন্টে লগইন করুন।',
      savedKeys: [],
      normalizedRows: rows,
    };
  }

  const teacherIdentifier = session.teacherId || session.teacherName || '';
  if (
    session.role === 'teacher' &&
    !teacherRBACService.validateSubjectOwnership(teacherIdentifier, grade, subject)
  ) {
    return {
      success: false,
      message: 'আপনার এই শ্রেণিতে এই বিষয়ের নম্বর এন্ট্রি করার অনুমতি নেই!',
      savedKeys: [],
      normalizedRows: rows,
    };
  }

  const limits = resolveSubjectMarksConfig(subject, grade, group);
  const normalizedRows: MobileMarkRow[] = rows.map((st) => {
    const writtenStatus = limits.writtenMax > 0 ? normalizeMarkSpecialStatus(st.writtenStatus) : null;
    const mcqStatus = limits.hasMcq ? normalizeMarkSpecialStatus(st.mcqStatus) : null;
    const practicalStatus = limits.hasPractical ? normalizeMarkSpecialStatus(st.practicalStatus) : null;

    const written = writtenStatus
      ? 0
      : Math.min(limits.writtenMax, Math.max(0, Number.isFinite(st.written) ? st.written : 0));
    const mcq =
      !limits.hasMcq || mcqStatus
        ? 0
        : Math.min(limits.mcqMax, Math.max(0, Number.isFinite(st.mcq) ? st.mcq : 0));
    const practical =
      !limits.hasPractical || practicalStatus
        ? 0
        : Math.min(limits.practicalMax, Math.max(0, Number.isFinite(st.practical) ? st.practical : 0));
    const total = written + mcq + practical;
    const summary = summarizeSubjectComponentStatuses([
      { enabled: limits.writtenMax > 0, status: writtenStatus, numeric: written },
      { enabled: limits.hasMcq, status: mcqStatus, numeric: mcq },
      { enabled: limits.hasPractical, status: practicalStatus, numeric: practical },
    ]);

    const cleanRow: MobileMarkRow = {
      id: st.id,
      roll: st.roll,
      name: st.name,
      religion: st.religion,
      written,
      mcq,
      practical,
      total,
    };
    if (writtenStatus) cleanRow.writtenStatus = writtenStatus;
    if (mcqStatus) cleanRow.mcqStatus = mcqStatus;
    if (practicalStatus) cleanRow.practicalStatus = practicalStatus;
    if (summary.totalStatus) cleanRow.totalStatus = summary.totalStatus;
    return cleanRow;
  });

  if (typeof window === 'undefined') {
    return { success: false, message: 'ব্রাউজার স্টোরেজ অনুপস্থিত।', savedKeys: [], normalizedRows };
  }

  const is9or10 = grade === '9th' || grade === '10th';
  const effectiveBranch = is9or10 ? groupKeyToBranch(group) : branch;
  const configuredSubjectsList = getActiveCurriculumSubjects(grade, group);
  const currSubObj = configuredSubjectsList.find((s) => s.name === subject || s.code === subject);
  const aliases = getAllSubjectAliases(subject);
  const allIdentifiers = Array.from(
    new Set([subject, currSubObj?.code || subject, currSubObj?.name || subject, ...aliases.names, ...aliases.codes]),
  ).filter(Boolean);

  const subjectFaith = getSubjectReligion(subject);
  const resolvedCode = subjectFaith
    ? getReligionSubjectCode(subjectFaith)
    : currSubObj?.code || subject;
  const resolvedName = subjectFaith
    ? getReligionSubjectDisplayName(subjectFaith)
    : currSubObj?.name || subject;

  const canonicalKeys = canonicalMarkKeysForSubject({
    exam,
    grade,
    branch: effectiveBranch,
    selectedGroup: group,
    subjectCode: resolvedCode,
    subjectName: resolvedName,
    fallbackIdent: subject,
  });
  const allCandidateKeys = candidateMarkKeys(exam, grade, effectiveBranch, group, allIdentifiers);
  const jsonVal = JSON.stringify(normalizedRows);
  const { writtenKeys: savedKeys } = writeCanonicalSubjectMarksToStorage({
    canonicalKeys,
    allCandidateKeysForSubject: allCandidateKeys,
    jsonValue: jsonVal,
  });

  const now = new Date();
  const shortTimeBn = now.toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit' });
  const timeStr = `${now.toLocaleDateString('bn-BD')} ${shortTimeBn}`;
  try {
    localStorage.setItem('sms_last_mark_save', timeStr);
  } catch {}

  const throttleKey = `marks:${exam}:${grade}:${effectiveBranch}:${subject}`;
  const lastAuditAt = autoAuditThrottleMap.get(throttleKey) || 0;
  const shouldLogAudit = mode === 'manual' || Date.now() - lastAuditAt > AUTO_AUDIT_THROTTLE_MS;

  if (shouldLogAudit) {
    autoAuditThrottleMap.set(throttleKey, Date.now());
    auditTrailService.addLog({
      action: 'UPDATE_EXAM_MARKS',
      category: 'MARKS',
      details: `[মোবাইল অ্যাপ${mode === 'auto' ? ' অটো-সেভ' : ''}] শ্রেণি ${grade} (${effectiveBranch}) এর বিষয় '${subject}' এর নম্বর সংরক্ষণ করা হয়েছে`,
      performedBy: session.teacherName || (session.role === 'admin' || session.role === 'super_admin' ? 'অ্যাডমিন' : 'শিক্ষক'),
      status: 'SUCCESS',
    });
  }

  if (!skipCloudSync) {
    const markEntityId = `${exam}-${grade}-${effectiveBranch}-${subject}`;
    syncQueueService
      .enqueue('exam_mark', markEntityId, 'UPDATE', {
        examId: exam,
        grade,
        branch: effectiveBranch,
        group,
        subject,
        marksCount: normalizedRows.length,
        marks: normalizedRows,
      })
      .catch(() => {});

    import('@/services/firebaseSyncService')
      .then(({ firebaseSyncService }) => {
        firebaseSyncService.syncMarksKeysToCloud(savedKeys).catch(() => {});
      })
      .catch(() => {});
  }

  window.dispatchEvent(new Event('storage'));

  return {
    success: true,
    message:
      mode === 'auto'
        ? `${subject} নম্বর স্বয়ংক্রিয়ভাবে সংরক্ষিত (${shortTimeBn})`
        : `${subject} বিষয়ের ${normalizedRows.length} জন শিক্ষার্থীর নম্বর সফলভাবে সংরক্ষিত হয়েছে!`,
    savedKeys,
    normalizedRows,
    savedTimeBn: shortTimeBn,
  };
}

export function saveClassTeacherDailyAttendance(params: {
  session: UserSession | null;
  date: string;
  grade: string;
  branch: string;
  records: StudentAttendanceRecord[];
  mode?: 'auto' | 'manual';
  skipCloudSync?: boolean;
}): {
  success: boolean;
  message: string;
  savedTimeBn?: string;
  presentCount?: number;
  absentCount?: number;
  leaveCount?: number;
} {
  const { session, date, grade, branch, records, mode = 'manual', skipCloudSync = false } = params;

  if (!session || (session.role !== 'admin' && session.role !== 'super_admin' && session.role !== 'teacher')) {
    return {
      success: false,
      message: 'অনুগ্রহ করে আগে শিক্ষক বা অ্যাডমিন অ্যাকাউন্টে লগইন করুন।',
    };
  }

  const classKey = `${grade}-${branch}`;
  const teacherIdentifier = session.teacherId || session.teacherName || '';
  if (
    session.role === 'teacher' &&
    !teacherRBACService.canTakeClassAttendance(teacherIdentifier, classKey)
  ) {
    return {
      success: false,
      message: 'শুধুমাত্র এই শ্রেণির দায়িত্বপ্রাপ্ত শ্রেণি শিক্ষক (Class Teacher) হাজিরা গ্রহণ করতে পারবেন!',
    };
  }

  const throttleKey = `att:${date}:${grade}:${branch}`;
  const lastAuditAt = autoAuditThrottleMap.get(throttleKey) || 0;
  const silentAudit = mode === 'auto' && Date.now() - lastAuditAt <= AUTO_AUDIT_THROTTLE_MS;
  if (!silentAudit) {
    autoAuditThrottleMap.set(throttleKey, Date.now());
  }

  const saved = attendanceService.saveAttendance({
    date,
    grade,
    branch,
    records,
    performedBy: session.teacherName || (session.role === 'admin' || session.role === 'super_admin' ? 'অ্যাডমিন' : 'শিক্ষক'),
    silentAudit,
    skipCloudSync,
  });

  if (!saved) {
    return {
      success: false,
      message: 'হাজিরা সংরক্ষণ করা যায়নি। আবার চেষ্টা করুন।',
    };
  }

  const presentCount = records.filter((r) => r.status === 'Present').length;
  const absentCount = records.filter((r) => r.status === 'Absent').length;
  const leaveCount = records.filter((r) => r.status === 'Leave').length;
  const savedTimeBn = new Date().toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit' });

  return {
    success: true,
    message:
      mode === 'auto'
        ? `অটো-সেভড (${savedTimeBn}) • উপস্থিত: ${presentCount}, অনুপস্থিত: ${absentCount}`
        : `${date} তারিখের ${records.length} জন শিক্ষার্থীর হাজিরা সফলভাবে সংরক্ষিত হয়েছে!`,
    savedTimeBn,
    presentCount,
    absentCount,
    leaveCount,
  };
}

/**
 * STRICT READ-LEVEL RBAC GUARD FOR MARKS VIEWING & ENTRY
 * Guarantees a teacher can ONLY load marks for subjects explicitly assigned to them.
 * Unassigned subjects return `{ authorized: false, rows: [] }` without reading storage.
 */
export function loadAuthorizedMobileMarkRows(params: {
  session: UserSession | null;
  exam: string;
  grade: string;
  branch: string;
  group: GroupKey;
  subject: string;
}): {
  authorized: boolean;
  rows: MobileMarkRow[];
  limits: SubjectMarksLimits;
  errorMessage?: string;
} {
  const { session, exam, grade, branch, group, subject } = params;
  const limits = resolveSubjectMarksConfig(subject || 'বাংলা ১ম পত্র', grade, group);

  if (!session || (session.role !== 'admin' && session.role !== 'super_admin' && session.role !== 'teacher')) {
    return {
      authorized: false,
      rows: [],
      limits,
      errorMessage: 'অনুগ্রহ করে আগে শিক্ষক বা অ্যাডমিন অ্যাকাউন্টে লগইন করুন।',
    };
  }

  if (session.role === 'teacher') {
    const teacherIdentifier = session.teacherId || session.teacherName || '';
    if (!teacherRBACService.validateSubjectOwnership(teacherIdentifier, grade, subject)) {
      return {
        authorized: false,
        rows: [],
        limits,
        errorMessage: 'আপনার শুধুমাত্র বরাদ্দকৃত বিষয়ের নম্বর দেখার ও এন্ট্রি করার অনুমতি রয়েছে।',
      };
    }
  }

  const loaded = loadMobileMarkRows({ exam, grade, branch, group, subject });
  return {
    authorized: true,
    rows: loaded.rows,
    limits: loaded.limits,
  };
}

export interface TeacherAssignedSubjectProgress {
  assignmentId: string;
  classId: string;
  subjectId: string;
  academicYear: number;
  branch: string;
  group: GroupKey;
  totalStudents: number;
  enteredCount: number;
  pendingCount: number;
  completionPct: number;
  limits: SubjectMarksLimits;
}

/**
 * Computes live marks-entry progress strictly across a teacher's authorized subject assignments.
 * Never reads or leaks marks for any unassigned subject.
 */
export function getTeacherAssignedSubjectsProgress(params: {
  session: UserSession | null;
  exam: string;
  assignments: SubjectAssignment[];
}): TeacherAssignedSubjectProgress[] {
  const { session, exam, assignments } = params;
  if (!session || (session.role !== 'admin' && session.role !== 'super_admin' && session.role !== 'teacher')) return [];

  const teacherIdentifier = session.teacherId || session.teacherName || '';
  const results: TeacherAssignedSubjectProgress[] = [];

  for (const sa of assignments) {
    if (
      session.role === 'teacher' &&
      !teacherRBACService.validateSubjectOwnership(teacherIdentifier, sa.classId, sa.subjectId)
    ) {
      continue;
    }

    const is9or10 = sa.classId === '9th' || sa.classId === '10th';
    const branch = is9or10 ? 'Science' : 'A';
    const group: GroupKey = 'science';
    const loaded = loadAuthorizedMobileMarkRows({
      session,
      exam,
      grade: sa.classId,
      branch,
      group,
      subject: sa.subjectId,
    });
    if (!loaded.authorized) continue;

    const totalStudents = loaded.rows.length;
    const enteredCount = loaded.rows.filter((r) => r.total > 0).length;
    const pendingCount = Math.max(0, totalStudents - enteredCount);
    const completionPct = totalStudents > 0 ? Math.round((enteredCount / totalStudents) * 100) : 0;

    results.push({
      assignmentId: sa.id,
      classId: sa.classId,
      subjectId: sa.subjectId,
      academicYear: sa.academicYear,
      branch,
      group,
      totalStudents,
      enteredCount,
      pendingCount,
      completionPct,
      limits: loaded.limits,
    });
  }

  return results;
}

// -----------------------------------------------------------------------------
// ABSENTEE GUARDIAN PHONE CALL TRACKER (PER DATE + CLASS + BRANCH)
// -----------------------------------------------------------------------------

export type AbsenteeCallOutcome =
  | 'যোগাযোগ হয়েছে'
  | 'অসুস্থতা'
  | 'পারিবারিক কাজ'
  | 'ফোন ধরেনি'
  | 'ছুটি নিয়েছে';

export const ABSENTEE_CALL_OUTCOMES: readonly AbsenteeCallOutcome[] = [
  'যোগাযোগ হয়েছে',
  'অসুস্থতা',
  'পারিবারিক কাজ',
  'ফোন ধরেনি',
  'ছুটি নিয়েছে',
];

export interface AbsenteeCallRecord {
  studentId: string;
  studentName: string;
  phone: string;
  calledAtIso: string;
  calledTimeBn: string;
  calledBy: string;
  outcome: AbsenteeCallOutcome;
  note?: string;
}

const BN_TO_EN_DIGITS: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

/** Normalizes Bengali/English phone numbers into a safe `tel:` dial string (or empty if invalid). */
export function sanitizeDialPhone(rawPhone?: string | null): string {
  if (!rawPhone) return '';
  const ascii = String(rawPhone).replace(/[০-৯]/g, (d) => BN_TO_EN_DIGITS[d] || d).trim();
  const hasPlus = ascii.startsWith('+');
  const digits = ascii.replace(/\D/g, '');
  if (digits.length < 6) return '';
  return hasPlus ? `+${digits}` : digits;
}

export function getAbsenteeCallStorageKey(date: string, grade: string, branch: string): string {
  return `sms_absentee_calls_${date}_${grade}_${branch}`;
}

export function getAbsenteeCallLogs(
  date: string,
  grade: string,
  branch: string
): Record<string, AbsenteeCallRecord> {
  if (typeof window === 'undefined' || !date || !grade) return {};
  try {
    const raw = localStorage.getItem(getAbsenteeCallStorageKey(date, grade, branch));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function recordAbsenteeCall(params: {
  date: string;
  grade: string;
  branch: string;
  studentId: string;
  studentName: string;
  phone?: string;
  calledBy: string;
  outcome?: AbsenteeCallOutcome;
  note?: string;
}): Record<string, AbsenteeCallRecord> {
  const {
    date,
    grade,
    branch,
    studentId,
    studentName,
    phone = '',
    calledBy,
    outcome = 'যোগাযোগ হয়েছে',
    note,
  } = params;

  const existing = getAbsenteeCallLogs(date, grade, branch);
  if (typeof window === 'undefined' || !studentId) return existing;

  const now = new Date();
  const calledTimeBn = now.toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit' });
  const updated: Record<string, AbsenteeCallRecord> = {
    ...existing,
    [studentId]: {
      studentId,
      studentName,
      phone: sanitizeDialPhone(phone) || phone,
      calledAtIso: now.toISOString(),
      calledTimeBn,
      calledBy,
      outcome,
      note: note?.trim() || undefined,
    },
  };

  try {
    localStorage.setItem(getAbsenteeCallStorageKey(date, grade, branch), JSON.stringify(updated));
    auditTrailService.addLog({
      action: 'CALL_ABSENTEE_GUARDIAN',
      category: 'ATTENDANCE',
      details: `[শিক্ষক অ্যাপ] অনুপস্থিত শিক্ষার্থী '${studentName}' (${grade}-${branch}, ${date}) এর অভিভাবককে কল করা হয়েছে (${outcome})`,
      performedBy: calledBy || 'শ্রেণি শিক্ষক',
      status: 'SUCCESS',
    });
    window.dispatchEvent(new Event('storage'));
  } catch {
    // Ignore quota failures
  }

  return updated;
}

export function clearAbsenteeCall(
  date: string,
  grade: string,
  branch: string,
  studentId: string
): Record<string, AbsenteeCallRecord> {
  const existing = getAbsenteeCallLogs(date, grade, branch);
  if (typeof window === 'undefined' || !existing[studentId]) return existing;

  const updated = { ...existing };
  delete updated[studentId];
  try {
    localStorage.setItem(getAbsenteeCallStorageKey(date, grade, branch), JSON.stringify(updated));
    window.dispatchEvent(new Event('storage'));
  } catch {
    // Ignore quota failures
  }
  return updated;
}

// -----------------------------------------------------------------------------
// ROLE-BASED MOBILE NAVIGATION MATRIX & ADMIN SCHOOL-WIDE SUMMARY
// -----------------------------------------------------------------------------

export type AdminMobileTab = 'home' | 'manage' | 'attendance' | 'marks' | 'menu';
export type TeacherRoleNavTab = 'home' | 'marks' | 'attendance' | 'leave' | 'more';

export interface MobileRoleNavItem {
  id: string;
  label: string;
  role: 'admin' | 'teacher';
}

/**
 * Single source of truth for role-separated mobile app bottom navigation menus.
 * Teachers never receive Admin menu tabs (`manage`, `menu`) and Admin receives
 * dedicated executive management tabs.
 */
export function getMobileNavItemsForRole(role: 'super_admin' | 'admin' | 'accounts' | 'teacher'): MobileRoleNavItem[] {
  if (role === 'admin' || role === 'super_admin') {
    return [
      { id: 'home', label: 'ড্যাশবোর্ড', role: 'admin' },
      { id: 'manage', label: 'পরিচালনা', role: 'admin' },
      { id: 'attendance', label: 'হাজিরা', role: 'admin' },
      { id: 'marks', label: 'নম্বর', role: 'admin' },
      { id: 'menu', label: 'মেনু', role: 'admin' },
    ];
  }
  return [
    { id: 'home', label: 'ড্যাশবোর্ড', role: 'teacher' },
    { id: 'marks', label: 'নম্বর', role: 'teacher' },
    { id: 'attendance', label: 'হাজিরা', role: 'teacher' },
    { id: 'leave', label: 'ছুটি', role: 'teacher' },
    { id: 'more', label: 'আরও', role: 'teacher' },
  ];
}

export interface ClassAttendanceBreakdown {
  grade: string;
  branch: string;
  total: number;
  present: number;
  absent: number;
  leave: number;
}

export interface SchoolWideAttendanceSummary {
  total: number;
  present: number;
  absent: number;
  leave: number;
  rate: number;
  classBreakdown: ClassAttendanceBreakdown[];
}

const SCHOOL_CLASS_BRANCH_PAIRS: ReadonlyArray<{ grade: string; branch: string }> = [
  { grade: '6th', branch: 'A' },
  { grade: '6th', branch: 'B' },
  { grade: '6th', branch: 'C' },
  { grade: '7th', branch: 'A' },
  { grade: '7th', branch: 'B' },
  { grade: '7th', branch: 'C' },
  { grade: '8th', branch: 'A' },
  { grade: '8th', branch: 'B' },
  { grade: '8th', branch: 'C' },
  { grade: '9th', branch: 'Science' },
  { grade: '9th', branch: 'Humanities' },
  { grade: '9th', branch: 'Commerce' },
  { grade: '10th', branch: 'Science' },
  { grade: '10th', branch: 'Humanities' },
  { grade: '10th', branch: 'Commerce' },
];

/**
 * Aggregates daily attendance across all grades/sections for the Principal/Admin mobile dashboard.
 */
export function getAdminSchoolWideAttendanceSummary(date: string): SchoolWideAttendanceSummary {
  const seenIds = new Set<string>();
  const classBreakdown: ClassAttendanceBreakdown[] = [];
  let total = 0;
  let present = 0;
  let absent = 0;
  let leave = 0;

  for (const { grade, branch } of SCHOOL_CLASS_BRANCH_PAIRS) {
    const recs = attendanceService.getAttendance(date, grade, branch);
    if (!recs || recs.length === 0) continue;

    let cTotal = 0;
    let cPresent = 0;
    let cAbsent = 0;
    let cLeave = 0;

    for (const r of recs) {
      if (seenIds.has(r.id)) continue;
      seenIds.add(r.id);
      cTotal++;
      if (r.status === 'Present') cPresent++;
      else if (r.status === 'Absent') cAbsent++;
      else if (r.status === 'Leave') cLeave++;
    }

    if (cTotal > 0) {
      total += cTotal;
      present += cPresent;
      absent += cAbsent;
      leave += cLeave;
      classBreakdown.push({
        grade,
        branch,
        total: cTotal,
        present: cPresent,
        absent: cAbsent,
        leave: cLeave,
      });
    }
  }

  const rate = total > 0 ? Math.round((present / total) * 100) : 0;
  return { total, present, absent, leave, rate, classBreakdown };
}
