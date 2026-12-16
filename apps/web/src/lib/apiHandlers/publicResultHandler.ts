import { NextRequest, NextResponse } from 'next/server';
import { buildCorsHeaders } from '@/lib/webApiSecurity';
import {
  enforcePublicRateLimit,
  expandBilingualExamTokens,
  getPublicClientIp,
  isMarkStorageKeyCompatibleWithStudent,
} from '@/lib/publicApiGuard';
import {
  getFirestoreDocumentAdmin,
  isServiceAccountConfigured,
  listFirestoreCollectionAdmin,
} from '@/lib/firebaseServerAdmin';

const BN_TO_EN_DIGITS: Record<string, string> = {
  '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4',
  '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9',
};

function normalizeDigits(val: unknown): string {
  return String(val ?? '')
    .trim()
    .replace(/[০-৯]/g, (d) => BN_TO_EN_DIGITS[d] || d)
    .replace(/^0+(\d)/, '$1');
}

function normalizeGradeKey(raw: unknown): string {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return '';
  if (s.includes('6') || s.includes('৬') || s.includes('ষষ্ঠ') || s.includes('six')) return '6th';
  if (s.includes('7') || s.includes('৭') || s.includes('সপ্তম') || s.includes('seven')) return '7th';
  if (s.includes('8') || s.includes('৮') || s.includes('অষ্টম') || s.includes('eight')) return '8th';
  if (s.includes('9') || s.includes('৯') || s.includes('নবম') || s.includes('nine')) return '9th';
  if (s.includes('10') || s.includes('১০') || s.includes('দশম') || s.includes('ten') || s.includes('ssc')) return '10th';
  return s;
}

function normalizeGroupKey(raw: unknown): string {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s || s === 'all' || s === 'general' || s === 'সাধারণ') return 'general';
  if (s.includes('sci') || s.includes('বিজ্ঞান')) return 'science';
  if (s.includes('hum') || s.includes('arts') || s.includes('মানবিক')) return 'humanities';
  if (s.includes('bus') || s.includes('com') || s.includes('ব্যবস')) return 'business';
  return s;
}

function sanitizePublicStudent(st: Record<string, unknown>): Record<string, unknown> {
  return {
    id: st.id,
    name: st.name,
    nameEn: st.nameEn || '',
    roll: st.roll,
    grade: st.grade,
    gradeBn: st.gradeBn || '',
    section: st.section || st.branch || 'A',
    branch: st.branch || st.section || 'A',
    group: st.group || 'সাধারণ',
    optionalSubject: st.optionalSubject || '',
    fatherName: st.fatherName || st.guardian || '',
    fatherNameEn: st.fatherNameEn || '',
    motherName: st.motherName || '',
    motherNameEn: st.motherNameEn || '',
    session: st.session || '',
    registrationNo: st.registrationNo || '',
    sscRoll: st.sscRoll || '',
    photo: '',
    gender: st.gender || '',
    religion: st.religion || '',
  };
}

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: buildCorsHeaders(req.headers.get('origin')) });
}

export async function GET(req: NextRequest) {
  const cors = buildCorsHeaders(req.headers.get('origin'));
  if (!isServiceAccountConfigured()) {
    return NextResponse.json(
      { success: false, serviceAccountConfigured: false, exams: [] },
      { status: 503, headers: cors }
    );
  }

  try {
    const examDoc = await getFirestoreDocumentAdmin('academic_data', 'exam_setup');
    const rawExams = Array.isArray(examDoc?.exams) ? (examDoc!.exams as Array<Record<string, unknown>>) : [];
    return NextResponse.json(
      {
        success: true,
        exams: rawExams,
      },
      { status: 200, headers: { ...cors, 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json(
      { success: false, error: 'Failed to load published exams' },
      { status: 500, headers: cors }
    );
  }
}

export async function POST(req: NextRequest) {
  const cors = buildCorsHeaders(req.headers.get('origin'));
  const clientIp = getPublicClientIp(req);
  const rate = enforcePublicRateLimit(`pub:result:${clientIp}`, 60, 5 * 60 * 1000);
  if (!rate.allowed) {
    return NextResponse.json(
      {
        success: false,
        error: 'অতিরিক্ত ফলাফল অনুসন্ধান করা হয়েছে। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।',
      },
      {
        status: 429,
        headers: { ...cors, 'Retry-After': String(rate.retryAfterSec) },
      }
    );
  }

  if (!isServiceAccountConfigured()) {
    return NextResponse.json(
      { success: false, error: 'Public result service unavailable on this host.' },
      { status: 503, headers: cors }
    );
  }

  try {
    const body = (await req.json()) as {
      exam?: string;
      grade?: string;
      group?: string;
      roll?: string;
    };
    const examTitle = String(body.exam || '').trim();
    const targetGrade = normalizeGradeKey(body.grade);
    const targetGroup = normalizeGroupKey(body.group);
    const targetRoll = normalizeDigits(body.roll);

    if (!examTitle || !targetGrade || !targetRoll) {
      return NextResponse.json(
        { success: false, error: 'Exam, grade, and roll are required.' },
        { status: 400, headers: cors }
      );
    }

    // 1. Strict publication gate (supports bilingual Bangla <-> English exam titles)
    const examDoc = await getFirestoreDocumentAdmin('academic_data', 'exam_setup');
    const exams = Array.isArray(examDoc?.exams) ? (examDoc!.exams as Array<Record<string, unknown>>) : [];
    const queryExamTokenSet = new Set(expandBilingualExamTokens([examTitle]));
    const matchedExam = exams.find((e) => {
      const idMatch = String(e.id || '').trim().toLowerCase() === examTitle.toLowerCase();
      const titleLower = String(e.title || e.name || '').trim().toLowerCase();
      return idMatch || (titleLower.length > 0 && queryExamTokenSet.has(titleLower));
    });
    const isPublished = matchedExam
      ? matchedExam.resultPublished === true || matchedExam.isPublished === true
      : false;

    if (!isPublished) {
      return NextResponse.json(
        {
          success: false,
          published: false,
          error: 'নির্বাচিত পরীক্ষার ফলাফল এখনো প্রকাশিত হয়নি।',
        },
        { status: 403, headers: cors }
      );
    }

    // 2. Find ONLY the single matching student
    const allStudents = await listFirestoreCollectionAdmin('students');
    const isClass9or10 = targetGrade === '9th' || targetGrade === '10th';
    const matchedStudent = allStudents.find((st) => {
      if (normalizeGradeKey(st.grade || st.gradeBn) !== targetGrade) return false;
      if (normalizeDigits(st.roll) !== targetRoll) return false;
      if (isClass9or10 && targetGroup !== 'general') {
        return normalizeGroupKey(st.group) === targetGroup;
      }
      return true;
    });

    if (!matchedStudent) {
      return NextResponse.json(
        {
          success: false,
          published: true,
          found: false,
          error: 'প্রদত্ত রোল ও শ্রেণিতে কোনো শিক্ষার্থী পাওয়া যায়নি।',
        },
        { status: 404, headers: cors }
      );
    }

    // 3. Extract ONLY the matched student's marks rows (bilingual exam match + strict section/group roll isolation)
    const allMarkDocs = await listFirestoreCollectionAdmin('exam_marks');
    const studentId = String(matchedStudent.id || '');
    const studentSection = String(matchedStudent.section || matchedStudent.branch || '');
    const studentGroupKey = isClass9or10
      ? normalizeGroupKey(matchedStudent.group || targetGroup)
      : 'general';
    const allRosterIds = new Set(
      allStudents.map((s) => String(s.id || '').trim()).filter(Boolean)
    );
    const examMatchTokens = expandBilingualExamTokens([
      examTitle,
      String(matchedExam?.id || ''),
      String(matchedExam?.title || ''),
      String(matchedExam?.name || ''),
    ]);

    const markEntries: Record<string, string> = {};
    for (const docItem of allMarkDocs) {
      const storageKey = String(docItem.storageKey || '');
      const rawVal = typeof docItem.value === 'string' ? docItem.value : '';
      if (!storageKey.startsWith('sms_marks_') || !rawVal) continue;
      const keyLower = storageKey.toLowerCase();
      const scopeCompatible = isMarkStorageKeyCompatibleWithStudent({
        storageKey,
        targetGrade,
        studentSection,
        targetGroup: studentGroupKey,
      });
      const examMatches = examMatchTokens.some((tok) => keyLower.includes(tok));
      if (!scopeCompatible || !examMatches) continue;

      try {
        const parsed = JSON.parse(rawVal);
        if (Array.isArray(parsed)) {
          const singleRows = parsed.filter((row: Record<string, unknown>) => {
            const rowId = String(row?.id || row?.studentId || '').trim();
            if (studentId && rowId === studentId) return true;
            // Never allow another known roster student's ID to match via shared Roll number
            if (rowId && allRosterIds.has(rowId) && rowId !== studentId) return false;
            return normalizeDigits(row?.roll) === targetRoll;
          });
          if (singleRows.length > 0) {
            markEntries[storageKey] = JSON.stringify(singleRows);
          }
        }
      } catch {
        // Skip malformed entry
      }
    }

    return NextResponse.json(
      {
        success: true,
        published: true,
        found: true,
        student: sanitizePublicStudent(matchedStudent),
        markEntries,
        exams,
      },
      { status: 200, headers: { ...cors, 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json(
      { success: false, error: 'Failed to look up result' },
      { status: 500, headers: cors }
    );
  }
}
