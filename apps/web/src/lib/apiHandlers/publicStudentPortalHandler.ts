import { NextRequest, NextResponse } from 'next/server';
import { buildCorsHeaders } from '@/lib/webApiSecurity';
import {
  enforcePublicRateLimit,
  getPublicClientIp,
} from '@/lib/publicApiGuard';
import {
  getFirestoreDocumentAdmin,
  isServiceAccountConfigured,
  listFirestoreCollectionAdmin,
} from '@/lib/firebaseServerAdmin';
import {
  findStudentForPublicResultAdmin,
  isSupabaseAdminConfigured,
  normalizeSchoolGradeKey,
  normalizeSchoolGroupKey,
} from '@/lib/supabaseServerAdmin';
import { isExamEffectivelyPublished } from '@/services/examService';
import {
  sanitizeStudentForPortal,
  toAsciiClean,
  verifyStudentPortalPasscode,
} from '@/lib/studentPortalUtils';

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, {
    status: 204,
    headers: buildCorsHeaders(req.headers.get('origin')),
  });
}

export async function POST(req: NextRequest) {
  const cors = buildCorsHeaders(req.headers.get('origin'));
  const clientIp = getPublicClientIp(req);
  const rate = enforcePublicRateLimit(`pub:student-portal:${clientIp}`, 15, 10 * 60 * 1000);
  if (!rate.allowed) {
    return NextResponse.json(
      {
        success: false,
        error: 'অতিরিক্ত লগইন প্রচেষ্টা করা হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।',
      },
      {
        status: 429,
        headers: { ...cors, 'Retry-After': String(rate.retryAfterSec) },
      },
    );
  }

  if (!isServiceAccountConfigured()) {
    return NextResponse.json(
      { success: false, error: 'Student portal cloud service unavailable.' },
      { status: 503, headers: cors },
    );
  }

  try {
    const body = (await req.json()) as {
      grade?: string;
      roll?: string;
      group?: string;
      passcode?: string;
    };

    const gradeKey = normalizeSchoolGradeKey(body.grade || '6th');
    const rollNorm = toAsciiClean(body.roll).replace(/\D/g, '').replace(/^0+/, '') || '0';
    const groupKey = normalizeSchoolGroupKey(body.group || '');
    const passcode = String(body.passcode || '').trim();

    if (!gradeKey || rollNorm === '0' || passcode.length < 4) {
      return NextResponse.json(
        {
          success: false,
          error: 'শ্রেণি, রোল নম্বর এবং অভিভাবকের মোবাইলের শেষ ৪ ডিজিট (বা জন্মতারিখ) সঠিকভাবে দিন।',
        },
        { status: 400, headers: cors },
      );
    }

    let matchedStudent: (Record<string, unknown> & { id: string }) | null = null;

    if (isSupabaseAdminConfigured()) {
      matchedStudent = await findStudentForPublicResultAdmin({
        gradeKey,
        rollNorm,
        groupKey: gradeKey === '9th' || gradeKey === '10th' ? groupKey : undefined,
      });
    } else {
      const all = await listFirestoreCollectionAdmin('students');
      matchedStudent =
        (all.find((s) => {
          const sGrade = normalizeSchoolGradeKey(s.grade, s.gradeBn);
          const sRoll = toAsciiClean(s.roll).replace(/\D/g, '').replace(/^0+/, '') || '0';
          if (sGrade !== gradeKey || sRoll !== rollNorm) return false;
          if ((gradeKey === '9th' || gradeKey === '10th') && groupKey && groupKey !== 'general') {
            return normalizeSchoolGroupKey(s.group) === groupKey;
          }
          return true;
        }) as (Record<string, unknown> & { id: string }) | undefined) || null;
    }

    // Generic 401 prevents roll-enumeration attacks
    if (!matchedStudent) {
      return NextResponse.json(
        {
          success: false,
          error: 'তথ্য মেলেনি। শ্রেণি, রোল ও নিবন্ধিত মোবাইলের শেষ ৪ ডিজিট যাচাই করুন।',
        },
        { status: 401, headers: cors },
      );
    }

    const check = verifyStudentPortalPasscode(matchedStudent, passcode);
    if (!check.verified) {
      return NextResponse.json(
        {
          success: false,
          error:
            check.reason === 'no_verifier_on_record'
              ? 'এই শিক্ষার্থীর প্রোফাইলে এখনো অভিভাবকের মোবাইল বা জন্মতারিখ যুক্ত নেই। বিদ্যালয় অফিসে যোগাযোগ করুন।'
              : 'তথ্য মেলেনি। শ্রেণি, রোল ও নিবন্ধিত মোবাইলের শেষ ৪ ডিজিট যাচাই করুন।',
        },
        { status: 401, headers: cors },
      );
    }

    const [examDoc, settingsDoc, noticesRaw] = await Promise.all([
      getFirestoreDocumentAdmin('academic_data', 'exam_setup').catch(() => null),
      getFirestoreDocumentAdmin('settings', 'general').catch(() => null),
      listFirestoreCollectionAdmin('notices').catch(() => []),
    ]);

    const rawExams = Array.isArray(examDoc?.exams)
      ? (examDoc!.exams as Array<Record<string, unknown>>)
      : [];
    const publishedExams = rawExams
      .filter((ex) =>
        isExamEffectivelyPublished(
          ex as {
            isPublished?: boolean;
            resultPublished?: boolean;
            publishScheduledAt?: string | null;
          },
        ),
      )
      .map((ex) => ({
        id: String(ex.id || ex.title || ''),
        title: String(ex.title || ex.name || ''),
        date: String(ex.date || ''),
      }));

    const notices = noticesRaw.slice(0, 8).map((n) => ({
      id: String(n.id || ''),
      title: String(n.title || ''),
      date: String(n.date || n.publishedAt || ''),
      category: String(n.category || 'সাধারণ'),
    }));

    return NextResponse.json(
      {
        success: true,
        school: {
          schoolName: String(settingsDoc?.schoolName || 'বরইতলী উচ্চ বিদ্যালয়'),
          eiin: String(settingsDoc?.eiinNumber || settingsDoc?.eiin || ''),
          address: String(settingsDoc?.address || ''),
        },
        student: sanitizeStudentForPortal(matchedStudent),
        publishedExams,
        notices,
      },
      { status: 200, headers: cors },
    );
  } catch {
    return NextResponse.json(
      { success: false, error: 'সার্ভারে সাময়িক ত্রুটি হয়েছে। আবার চেষ্টা করুন।' },
      { status: 500, headers: cors },
    );
  }
}
