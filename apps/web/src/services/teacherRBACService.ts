'use client';

import { auditTrailService } from './auditTrailService';
import { hashPassword } from '@/lib/passwordUtils';

// ==============================================================================
// TEACHER MANAGEMENT & ROLE-BASED ACCESS CONTROL (RBAC) SERVICE ENGINE
// ==============================================================================

export interface TeacherRecord {
  id: string;
  name: string;
  phone: string; // Login Username
  designation: string;
  dob: string; // YYYY-MM-DD
  photoUrl?: string;
  /** Transparent PNG data URL of the teacher's specimen signature (optional). */
  signatureUrl?: string;
  qualification?: string; // e.g. এম.এসসি, বি.এড
  indexNo?: string; // MPO / Index No
  joiningDate?: string; // YYYY-MM-DD
  email?: string;
  bloodGroup?: string;
  subjectSpecialty?: string;
  status: 'active' | 'inactive';
  staffCategory?: 'teacher' | 'staff';
  passwordHash: string; // bcrypt / argon2 hash
  mustChangePassword: boolean; // First login password change flag
  createdAt: string;
}

export interface SubjectAssignment {
  id: string;
  teacherId: string;
  classId: string; // e.g. "8th"
  subjectId: string; // e.g. "Math"
  academicYear: number; // e.g. 2026
}

export interface ClassTeacherAssignment {
  id: string;
  teacherId: string;
  classId: string; // e.g. "8th-A"
  academicYear: number; // e.g. 2026
}

export interface MarkEntryPayload {
  studentId: string;
  classId: string;
  subjectId: string;
  examId: string;
  obtainedMarks: number;
  fullMarks: number;
  academicYear: number;
  enteredBy: string; // teacherId
}

export interface AttendancePayload {
  studentId: string;
  classId: string;
  date: string;
  status: 'present' | 'absent' | 'late';
  markedBy: string; // teacherId
}

let subjectAssignmentSeq = 0;

export function normalizeTeacherStatus(raw: unknown): 'active' | 'inactive' {
  const s = String(raw ?? '').trim().toLowerCase();
  if (['inactive', 'disabled', 'suspended', 'terminated', 'resigned', 'archived'].includes(s)) {
    return 'inactive';
  }
  return 'active';
}

function normalizeStoredTeacherRecord(t: any): TeacherRecord {
  const status = normalizeTeacherStatus(t?.status);
  const staffCategory =
    t?.staffCategory === 'staff'
      ? 'staff'
      : t?.staffCategory === 'teacher'
        ? 'teacher'
        : undefined;
  const passwordHash = String(t?.passwordHash || t?.password || '');
  return {
    id: String(t?.id || ''),
    name: String(t?.name || ''),
    phone: t?.phone !== undefined ? String(t.phone) : String(t?.mobile || ''),
    designation: String(t?.designation || 'সহকারী শিক্ষক'),
    dob: String(t?.dob || '1990-01-01'),
    status,
    staffCategory,
    passwordHash,
    mustChangePassword:
      t?.mustChangePassword !== undefined ? Boolean(t.mustChangePassword) : Boolean(passwordHash),
    createdAt: String(t?.createdAt || new Date().toISOString()),
    photoUrl: t?.photoUrl || t?.photo || undefined,
    signatureUrl: t?.signatureUrl || t?.signature || undefined,
    qualification: t?.qualification || undefined,
    indexNo: t?.indexNo || undefined,
    joiningDate: t?.joiningDate || undefined,
    email: t?.email || undefined,
    bloodGroup: t?.bloodGroup || undefined,
    subjectSpecialty:
      t?.subjectSpecialty || (t?.subject && t.subject !== 'সাধারণ' ? String(t.subject) : undefined),
  };
}

function triggerRbacAssignmentsCloudSync(): void {
  import('./firebaseSyncService')
    .then(({ firebaseSyncService }) => {
      if (typeof (firebaseSyncService as any).scheduleRbacAssignmentsCloudSync === 'function') {
        (firebaseSyncService as any).scheduleRbacAssignmentsCloudSync();
      } else {
        void firebaseSyncService.syncRbacAssignmentsToCloud().catch(() => {});
      }
    })
    .catch(() => {});
}

class TeacherRBACService {

  // ---------------------------------------------------------------------------
  // 1. TEACHER CRUD & CREDENTIAL MANAGMENT (ADMIN ONLY)
  // ---------------------------------------------------------------------------

  getTeachers(): TeacherRecord[] {
    if (typeof window === 'undefined') return [];
    const byId = new Map<string, TeacherRecord>();
    const order: string[] = [];

    const storedRBAC = localStorage.getItem('sms_rbac_teachers');
    const storedList = localStorage.getItem('sms_teachers_list');

    if (storedRBAC) {
      try {
        const parsed = JSON.parse(storedRBAC);
        if (Array.isArray(parsed)) {
          for (const raw of parsed) {
            if (!raw || !raw.id) continue;
            const norm = normalizeStoredTeacherRecord(raw);
            if (!byId.has(norm.id)) order.push(norm.id);
            byId.set(norm.id, norm);
          }
        }
      } catch {}
    }

    if (storedList) {
      try {
        const rawList = JSON.parse(storedList);
        if (Array.isArray(rawList)) {
          for (const raw of rawList) {
            if (!raw || !raw.id) continue;
            const norm = normalizeStoredTeacherRecord(raw);
            const existing = byId.get(norm.id);
            if (!existing) {
              order.push(norm.id);
              byId.set(norm.id, norm);
            } else {
              byId.set(norm.id, {
                ...norm,
                ...existing,
                phone: existing.phone || norm.phone,
                passwordHash: existing.passwordHash || norm.passwordHash,
                photoUrl: existing.photoUrl || norm.photoUrl,
                signatureUrl: existing.signatureUrl || norm.signatureUrl,
                qualification: existing.qualification || norm.qualification,
                indexNo: existing.indexNo || norm.indexNo,
                joiningDate: existing.joiningDate || norm.joiningDate,
                email: existing.email || norm.email,
                bloodGroup: existing.bloodGroup || norm.bloodGroup,
                subjectSpecialty: existing.subjectSpecialty || norm.subjectSpecialty,
                staffCategory: existing.staffCategory || norm.staffCategory,
              });
            }
          }
        }
      } catch {}
    }

    return order.map((id) => byId.get(id)!).filter(Boolean);
  }

  async createTeacher(
    data: Omit<TeacherRecord, 'id' | 'createdAt' | 'mustChangePassword'>
  ): Promise<{
    success: boolean;
    message: string;
    teacher?: TeacherRecord;
    cloudSynced?: boolean;
    warning?: string;
  }> {
    if (typeof window === 'undefined') return { success: false, message: 'Browser environment missing' };
    
    const teachers = this.getTeachers();

    const isStaffMember = data.staffCategory === 'staff';
    const trimmedPhone = (data.phone || '').trim();

    // Check Unique Phone (Username) Constraint whenever phone is provided
    if (trimmedPhone) {
      const existing = teachers.find(t => (t.phone || '').trim() === trimmedPhone);
      if (existing) {
        return { success: false, message: `ফোন নম্বর/ইউজারনেম '${data.phone}' ইতিমধ্যে রেজিস্টার করা আছে!` };
      }
    } else if (!isStaffMember) {
      return { success: false, message: 'অনুগ্রহ করে শিক্ষকের মোবাইল নম্বর প্রদান করুন!' };
    }

    const rawPassword = data.passwordHash?.trim() || '';
    if (!isStaffMember && (!rawPassword || rawPassword.length < 6)) {
      return { success: false, message: 'অনুগ্রহ করে কমপক্ষে ৬ অক্ষরের প্রাথমিক পাসওয়ার্ড প্রদান করুন!' };
    }
    if (rawPassword && rawPassword.length < 6) {
      return { success: false, message: 'পাসওয়ার্ড দিলে কমপক্ষে ৬ অক্ষরের হতে হবে!' };
    }
    const secureHash = rawPassword
      ? rawPassword.startsWith('pbkdf2:')
        ? rawPassword
        : await hashPassword(rawPassword)
      : '';

    const idPrefix = isStaffMember ? 'STF' : 'TCH';
    const newTeacher: TeacherRecord = {
      ...data,
      phone: trimmedPhone,
      staffCategory: isStaffMember ? 'staff' : 'teacher',
      passwordHash: secureHash,
      id: `${idPrefix}-${Math.floor(1000 + Math.random() * 9000)}`,
      mustChangePassword: Boolean(secureHash),
      createdAt: new Date().toISOString()
    };

    const updated = [newTeacher, ...teachers];
    localStorage.setItem('sms_rbac_teachers', JSON.stringify(updated));

    // Also sync to sms_teachers_list for app and login portal
    const listFormat = updated.map(t => ({
      id: t.id,
      name: t.name,
      designation: t.designation,
      subject: t.subjectSpecialty || (t as any).subject || 'সাধারণ',
      qualification: t.qualification || 'স্নাতক / স্নাতকোত্তর',
      indexNo: t.indexNo || '',
      joiningDate: t.joiningDate || '',
      bloodGroup: t.bloodGroup || '',
      photoUrl: t.photoUrl || '',
      signatureUrl: t.signatureUrl || '',
      mobile: t.phone,
      phone: t.phone,
      email: t.email || `${t.id.toLowerCase()}@school.edu.bd`,
      passwordHash: t.passwordHash,
      dob: t.dob,
      status: t.status,
      staffCategory: t.staffCategory,
      mustChangePassword: t.mustChangePassword
    }));
    localStorage.setItem('sms_teachers_list', JSON.stringify(listFormat));

    let cloudSynced = false;
    let warning: string | undefined;
    if (process.env.NODE_ENV !== 'test') {
      try {
        const { firebaseSyncService } = await import('./firebaseSyncService');
        const syncRes = await firebaseSyncService.syncTeacherToCloudDetailed(newTeacher);
        cloudSynced = syncRes.ok;
        if (!syncRes.ok) {
          warning = syncRes.error || 'ক্লাউডে সিঙ্ক হয়নি — ইন্টারনেট বা অ্যাডমিন লগইন চেক করুন।';
        }
      } catch {
        warning = 'ক্লাউডে সিঙ্ক হয়নি — পরে "ক্লাউডে সিঙ্ক করুন" বাটনে চাপ দিন।';
      }
    }

    return {
      success: true,
      cloudSynced,
      warning,
      message: warning
        ? `${isStaffMember ? 'কর্মচারী' : 'শিক্ষক'} লোকালি যুক্ত হয়েছে, তবে ক্লাউডে সিঙ্ক হয়নি: ${warning}`
        : isStaffMember
          ? 'কর্মচারী সফলভাবে যুক্ত ও ক্লাউডে সিঙ্ক করা হয়েছে!'
          : 'শিক্ষক সফলভাবে যুক্ত ও ক্লাউডে সিঙ্ক করা হয়েছে!',
      teacher: newTeacher,
    };
  }

  async resetPassword(
    teacherId: string,
    newRawPassword: string
  ): Promise<{ success: boolean; message: string; cloudSynced?: boolean; warning?: string }> {
    const teachers = this.getTeachers();
    const idx = teachers.findIndex(t => t.id === teacherId);
    if (idx === -1) return { success: false, message: 'শিক্ষক খুঁজে পাওয়া যায়নি' };

    const secureHash = newRawPassword.startsWith('pbkdf2:') ? newRawPassword : await hashPassword(newRawPassword);
    teachers[idx].passwordHash = secureHash; // SEC-102: PBKDF2 hash
    teachers[idx].mustChangePassword = true; // Mandatory password change flag reactivated
    localStorage.setItem('sms_rbac_teachers', JSON.stringify(teachers));

    const listFormat = teachers.map(t => ({
      id: t.id,
      name: t.name,
      designation: t.designation,
      subject: t.subjectSpecialty || (t as any).subject || 'সাধারণ',
      qualification: t.qualification || 'স্নাতক / স্নাতকোত্তর',
      indexNo: t.indexNo || '',
      joiningDate: t.joiningDate || '',
      bloodGroup: t.bloodGroup || '',
      photoUrl: t.photoUrl || '',
      signatureUrl: t.signatureUrl || '',
      mobile: t.phone,
      phone: t.phone,
      email: t.email || `${t.id.toLowerCase()}@school.edu.bd`,
      passwordHash: t.passwordHash,
      dob: t.dob,
      status: t.status,
      staffCategory: t.staffCategory,
      mustChangePassword: t.mustChangePassword
    }));
    localStorage.setItem('sms_teachers_list', JSON.stringify(listFormat));

    let cloudSynced = false;
    let warning: string | undefined;
    try {
      const { firebaseSyncService } = await import('./firebaseSyncService');
      const { buildApiUrl, canSendAuthTokenToUrl } = await import('@/lib/apiOrigin');
      const { settingsService } = await import('./settingsService');
      const token = await firebaseSyncService.ensureAuthToken().catch(() => null);
      if (token && typeof window !== 'undefined' && typeof fetch === 'function') {
        const apiUrl = buildApiUrl('/api/auth/teacher-password/', {
          settingsBackendUrl: settingsService.getSettings().apiBackendUrl,
        });
        if (canSendAuthTokenToUrl(apiUrl)) {
          const serverRes = await fetch(apiUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              targetTeacherId: teacherId,
              newPassword: newRawPassword.trim(),
            }),
          });
          const serverJson = (await serverRes.json().catch(() => null)) as {
            success?: boolean;
            error?: string;
          } | null;
          if (serverRes.ok && serverJson?.success) {
            cloudSynced = true;
          }
        }
      }
      if (!cloudSynced) {
        const syncRes = await firebaseSyncService.syncTeacherToCloudDetailed(teachers[idx]);
        cloudSynced = syncRes.ok;
        if (!syncRes.ok) {
          warning =
            syncRes.error ||
            'লোকালি সেভ হয়েছে, কিন্তু ক্লাউডে সিঙ্ক হয়নি — শিক্ষক নতুন পাসওয়ার্ডে লগইন করতে পারবেন না!';
        }
      }
    } catch {
      warning =
        'লোকালি সেভ হয়েছে, কিন্তু ক্লাউডে সিঙ্ক হয়নি — ইন্টারনেট চেক করে "ক্লাউডে সিঙ্ক করুন" বাটনে চাপ দিন।';
    }

    return {
      success: true,
      cloudSynced,
      warning,
      message: warning
        ? `সতর্কতা: পাসওয়ার্ড লোকালি সেভ হয়েছে, তবে ক্লাউডে সিঙ্ক হয়নি (${warning})`
        : 'পাসওয়ার্ড রিসেট ও ক্লাউডে সিঙ্ক সফল হয়েছে! প্রথম লগইনে পরিবর্তনের ফ্ল্যাগ অ্যাক্টিভ হয়েছে।',
    };
  }

  async updateTeacher(
    id: string,
    data: Partial<TeacherRecord> & { password?: string }
  ): Promise<{ success: boolean; message: string; cloudSynced?: boolean; warning?: string }> {
    if (typeof window === 'undefined') return { success: false, message: 'Browser environment missing' };
    
    const teachers = this.getTeachers();
    const idx = teachers.findIndex(t => t.id === id);
    if (idx === -1) return { success: false, message: 'শিক্ষক খুঁজে পাওয়া যায়নি!' };

    const nextPhone = data.phone !== undefined ? data.phone.trim() : teachers[idx].phone;
    if (nextPhone && nextPhone !== (teachers[idx].phone || '').trim()) {
      const existing = teachers.find(t => (t.phone || '').trim() === nextPhone && t.id !== id);
      if (existing) {
        return { success: false, message: `ফোন নম্বর '${data.phone}' দিয়ে ইতিমধ্যে একজন সদস্য যুক্ত আছেন!` };
      }
    }

    let nextPasswordHash = teachers[idx].passwordHash;
    let passwordChanged = false;
    if (data.password && data.password.trim()) {
      const cleanPass = data.password.trim();
      nextPasswordHash = cleanPass.startsWith('pbkdf2:') ? cleanPass : await hashPassword(cleanPass);
      passwordChanged = true;
    }

    const updatedTeacher: TeacherRecord = {
      ...teachers[idx],
      ...data,
      phone: nextPhone,
      passwordHash: nextPasswordHash,
      ...(passwordChanged ? { mustChangePassword: true } : {}),
    };

    teachers[idx] = updatedTeacher;
    localStorage.setItem('sms_rbac_teachers', JSON.stringify(teachers));

    const listFormat = teachers.map(t => ({
      id: t.id,
      name: t.name,
      designation: t.designation,
      subject: t.subjectSpecialty || (t as any).subject || 'সাধারণ',
      qualification: t.qualification || 'স্নাতক / স্নাতকোত্তর',
      indexNo: t.indexNo || '',
      joiningDate: t.joiningDate || '',
      bloodGroup: t.bloodGroup || '',
      photoUrl: t.photoUrl || '',
      signatureUrl: t.signatureUrl || '',
      mobile: t.phone,
      phone: t.phone,
      email: t.email || `${t.id.toLowerCase()}@school.edu.bd`,
      passwordHash: t.passwordHash,
      dob: t.dob,
      status: t.status,
      staffCategory: t.staffCategory,
      mustChangePassword: t.mustChangePassword
    }));
    localStorage.setItem('sms_teachers_list', JSON.stringify(listFormat));
    window.dispatchEvent(new Event('storage'));

    let cloudSynced = false;
    let warning: string | undefined;
    if (process.env.NODE_ENV !== 'test') {
      try {
        const { firebaseSyncService } = await import('./firebaseSyncService');
        const syncRes = await firebaseSyncService.syncTeacherToCloudDetailed(updatedTeacher);
        cloudSynced = syncRes.ok;
        if (!syncRes.ok) {
          warning = syncRes.error || 'লোকালি আপডেট হয়েছে, কিন্তু ক্লাউডে সিঙ্ক হয়নি।';
        }
      } catch {
        warning = 'লোকালি আপডেট হয়েছে, কিন্তু ক্লাউডে সিঙ্ক হয়নি।';
      }
    }

    return {
      success: true,
      cloudSynced,
      warning,
      message: warning
        ? `শিক্ষকের তথ্য লোকালি আপডেট হয়েছে, তবে ক্লাউডে সিঙ্ক হয়নি: ${warning}`
        : 'শিক্ষকের তথ্য সফলভাবে আপডেট ও ক্লাউডে সিঙ্ক করা হয়েছে!',
    };
  }

  async syncAllTeachersToCloud(): Promise<{ ok: boolean; count: number; error?: string }> {
    const teachers = this.getTeachers();
    if (teachers.length === 0) return { ok: true, count: 0 };
    try {
      const { firebaseSyncService } = await import('./firebaseSyncService');
      return await firebaseSyncService.syncTeachersBatchToCloud(teachers as Array<Record<string, any>>);
    } catch (err: any) {
      return {
        ok: false,
        count: 0,
        error: err?.message || 'শিক্ষকদের তথ্য ক্লাউডে সিঙ্ক করা যায়নি।',
      };
    }
  }

  // ---------------------------------------------------------------------------
  // 2. ASSIGNMENT ENGINE (Subject Assignments & Class Teacher)
  // ---------------------------------------------------------------------------

  getSubjectAssignments(): SubjectAssignment[] {
    if (typeof window === 'undefined') return [];
    const stored = localStorage.getItem('sms_rbac_subject_assignments');
    if (stored) {
      try {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed)) return parsed;
      } catch (e) {}
    }
    return [];
  }

  private buildUniqueSubjectAssignmentId(classId: string): string {
    subjectAssignmentSeq = (subjectAssignmentSeq + 1) % 1_000_000;
    const safeCls = String(classId || 'cls').replace(/[^a-zA-Z0-9]/g, '');
    return `SA-${Date.now()}-${subjectAssignmentSeq}-${safeCls}`;
  }

  assignSubject(
    teacherId: string,
    classId: string,
    subjectId: string,
    academicYear: number = 2026,
    options?: { replaceExistingForSubject?: boolean }
  ): { success: boolean; message: string } {
    const assignments = this.getSubjectAssignments();
    const cleanSubject = subjectId.trim();

    // UNIQUE Constraint Check (teacher_id + class_id + subject_id + academic_year)
    const exists = assignments.some(
      (a) =>
        a.teacherId === teacherId &&
        a.classId === classId &&
        a.subjectId.trim() === cleanSubject &&
        a.academicYear === academicYear
    );

    if (exists) {
      return { success: false, message: 'এই শিক্ষককে উক্ত শ্রেণি ও বিষয়ে ইতিমধ্যে এসাইন করা আছে!' };
    }

    const baseList = options?.replaceExistingForSubject
      ? assignments.filter(
          (a) =>
            !(
              a.classId === classId &&
              a.subjectId.trim() === cleanSubject &&
              a.academicYear === academicYear
            )
        )
      : assignments;

    const newAssignment: SubjectAssignment = {
      id: this.buildUniqueSubjectAssignmentId(classId),
      teacherId,
      classId,
      subjectId: cleanSubject,
      academicYear,
    };

    localStorage.setItem(
      'sms_rbac_subject_assignments',
      JSON.stringify([...baseList, newAssignment])
    );
    auditTrailService.addLog({
      action: 'ASSIGN_SUBJECT',
      category: 'RBAC',
      details: `শিক্ষক (ID: ${teacherId}) কে শ্রেণি ${classId}-এ '${cleanSubject}' বিষয় বরাদ্দ দেওয়া হয়েছে`,
      performedBy: 'অ্যাডমিন',
      status: 'SUCCESS',
    });
    window.dispatchEvent(new Event('storage'));
    triggerRbacAssignmentsCloudSync();
    return { success: true, message: 'বিষয়ভিত্তিক ক্লাস বণ্টন সফল হয়েছে!' };
  }

  /**
   * Atomic O(1) multi-class subject assignment / replacement / clear.
   * Performs 1 localStorage write, 1 audit log, 1 storage event, and 1 debounced cloud sync.
   */
  assignSubjectsBulk(params: {
    teacherId: string;
    classIds: string[];
    subjectId: string;
    matchKeywords?: string[];
    academicYear?: number;
    replaceExistingForSubject?: boolean;
  }): {
    success: boolean;
    assignedCount: number;
    removedCount: number;
    message: string;
  } {
    const cleanSubject = String(params.subjectId || '').trim();
    const targetClasses = Array.from(
      new Set((params.classIds || []).map((c) => String(c || '').trim()).filter(Boolean))
    );
    const academicYear = params.academicYear ?? 2026;
    const replaceExisting = params.replaceExistingForSubject !== false;
    const cleanTeacherId = String(params.teacherId || '').trim();
    const keywords = (params.matchKeywords || []).map((k) => k.trim()).filter(Boolean);

    if (!cleanSubject || targetClasses.length === 0) {
      return {
        success: false,
        assignedCount: 0,
        removedCount: 0,
        message: 'শ্রেণি ও বিষয় সঠিকভাবে নির্বাচন করুন!',
      };
    }

    const classSet = new Set(targetClasses);
    const matchesSubject = (candidateSub: string) => {
      const s = String(candidateSub || '').trim();
      if (s === cleanSubject) return true;
      if (keywords.length > 0 && keywords.some((kw) => s.includes(kw))) return true;
      return false;
    };

    const current = this.getSubjectAssignments();
    let removedCount = 0;

    const retained = current.filter((a) => {
      if (!classSet.has(a.classId) || a.academicYear !== academicYear) return true;
      if (!matchesSubject(a.subjectId)) return true;
      if (!cleanTeacherId || replaceExisting) {
        removedCount++;
        return false;
      }
      return true;
    });

    const additions: SubjectAssignment[] = [];
    if (cleanTeacherId) {
      for (const cls of targetClasses) {
        const alreadyThere = retained.some(
          (a) =>
            a.teacherId === cleanTeacherId &&
            a.classId === cls &&
            a.subjectId.trim() === cleanSubject &&
            a.academicYear === academicYear
        );
        if (!alreadyThere) {
          additions.push({
            id: this.buildUniqueSubjectAssignmentId(cls),
            teacherId: cleanTeacherId,
            classId: cls,
            subjectId: cleanSubject,
            academicYear,
          });
        }
      }
    }

    const nextList = [...retained, ...additions];
    localStorage.setItem('sms_rbac_subject_assignments', JSON.stringify(nextList));
    auditTrailService.addLog({
      action: cleanTeacherId ? 'BULK_ASSIGN_SUBJECT' : 'BULK_REMOVE_SUBJECT_ASSIGNMENT',
      category: 'RBAC',
      details: cleanTeacherId
        ? `শিক্ষক (ID: ${cleanTeacherId}) কে [${targetClasses.join(', ')}] শ্রেণিতে '${cleanSubject}' বিষয় একযোগে বণ্টন করা হয়েছে`
        : `[${targetClasses.join(', ')}] শ্রেণি থেকে '${cleanSubject}' বিষয় বণ্টন বাতিল করা হয়েছে`,
      performedBy: 'অ্যাডমিন',
      status: 'SUCCESS',
    });
    window.dispatchEvent(new Event('storage'));
    triggerRbacAssignmentsCloudSync();

    return {
      success: true,
      assignedCount: additions.length,
      removedCount,
      message: cleanTeacherId
        ? `${targetClasses.length > 1 ? `সকল নির্বাচিত শ্রেণিতে (${targetClasses.length}টি)` : 'নির্বাচিত শ্রেণিতে'} '${cleanSubject}' বণ্টন সম্পন্ন হয়েছে!`
        : `'${cleanSubject}' শিক্ষক বরাদ্দ বাতিল করা হয়েছে!`,
    };
  }

  removeSubjectAssignment(id: string): { success: boolean; message: string } {
    const assignments = this.getSubjectAssignments();
    const target = assignments.find(a => a.id === id);
    const updated = assignments.filter(a => a.id !== id);
    localStorage.setItem('sms_rbac_subject_assignments', JSON.stringify(updated));
    if (target) {
      auditTrailService.addLog({
        action: 'REMOVE_SUBJECT_ASSIGNMENT',
        category: 'RBAC',
        details: `শিক্ষক (ID: ${target.teacherId}) এর শ্রেণি ${target.classId} থেকে '${target.subjectId}' বিষয় বরাদ্দ বাতিল করা হয়েছে`,
        performedBy: 'অ্যাডমিন',
        status: 'SUCCESS'
      });
    }
    window.dispatchEvent(new Event('storage'));
    triggerRbacAssignmentsCloudSync();
    return { success: true, message: 'বিষয় বণ্টন সফলভাবে বাতিল করা হয়েছে!' };
  }

  deleteTeacher(id: string): { success: boolean; message: string } {
    if (typeof window === 'undefined') return { success: false, message: 'Browser missing' };
    const teachers = this.getTeachers();
    const target = teachers.find(t => t.id === id);
    const updated = teachers.filter(t => t.id !== id);
    localStorage.setItem('sms_rbac_teachers', JSON.stringify(updated));
    localStorage.setItem('sms_teachers_list', JSON.stringify(updated));
    
    // Clean up their assignments as well
    const assignments = this.getSubjectAssignments().filter(a => a.teacherId !== id);
    localStorage.setItem('sms_rbac_subject_assignments', JSON.stringify(assignments));

    const classTeachers = this.getClassTeachers().filter(ct => ct.teacherId !== id);
    localStorage.setItem('sms_rbac_class_teachers', JSON.stringify(classTeachers));

    auditTrailService.addLog({
      action: 'DELETE_TEACHER',
      category: 'RBAC',
      details: `শিক্ষক '${target?.name || id}' (ID: ${id}) এর রেকর্ড ও সকল পারমিশন ডিলিট করা হয়েছে`,
      performedBy: 'অ্যাডমিন',
      status: 'SUCCESS'
    });

    window.dispatchEvent(new Event('storage'));
    import('./firebaseSyncService')
      .then(({ firebaseSyncService }) => {
        void firebaseSyncService.deleteTeacherFromCloud(id);
        void firebaseSyncService.syncRbacAssignmentsToCloud();
      })
      .catch(() => {});
    return { success: true, message: 'শিক্ষকের তথ্য ও সকল অ্যাসাইনমেন্ট সফলভাবে মুছে ফেলা হয়েছে!' };
  }

  clearAllTeachers(): { success: boolean; message: string; count: number } {
    if (typeof window === 'undefined') return { success: false, message: 'Browser missing', count: 0 };
    const teachers = this.getTeachers();
    const count = teachers.length;
    localStorage.setItem('sms_rbac_teachers', JSON.stringify([]));
    localStorage.setItem('sms_teachers_list', JSON.stringify([]));
    localStorage.setItem('sms_rbac_subject_assignments', JSON.stringify([]));
    localStorage.setItem('sms_rbac_class_teachers', JSON.stringify([]));
    localStorage.setItem('sms_teacher_leave_applications', JSON.stringify([]));
    localStorage.setItem('sms_teacher_leaves', JSON.stringify([]));
    
    // Also remove any teacher auth lockout keys & attendance
    const allKeys = Object.keys(localStorage);
    allKeys.forEach(k => {
      if (k.startsWith('sms_auth_lock_') || k.startsWith('sms_teacher_attendance_')) {
        localStorage.removeItem(k);
      }
    });

    auditTrailService.addLog({
      action: 'CLEAR_ALL_TEACHERS',
      category: 'RBAC',
      details: `সকল শিক্ষক ও স্টাফ রেকর্ড (${count} জন) সিস্টেম থেকে স্থায়ীভাবে মুছে ফেলা হয়েছে`,
      performedBy: 'অ্যাডমিন',
      status: 'SUCCESS'
    });

    window.dispatchEvent(new Event('storage'));
    return { success: true, message: `সকল শিক্ষকের তথ্য (${count} জন) সফলভাবে মুছে ফেলা হয়েছে!`, count };
  }

  getClassTeachers(): ClassTeacherAssignment[] {
    if (typeof window === 'undefined') return [];
    const stored = localStorage.getItem('sms_rbac_class_teachers');
    if (stored) {
      try { return JSON.parse(stored); } catch (e) {}
    }
    return [];
  }

  assignClassTeacher(teacherId: string, classId: string, academicYear: number = 2026): { success: boolean; message: string } {
    const classTeachers = this.getClassTeachers();

    const existingIndex = classTeachers.findIndex(ct => ct.classId === classId && ct.academicYear === academicYear);
    
    const newEntry: ClassTeacherAssignment = {
      id: `CT-${Date.now()}`,
      teacherId,
      classId,
      academicYear
    };

    let updated: ClassTeacherAssignment[];
    if (existingIndex !== -1) {
      updated = [...classTeachers];
      updated[existingIndex] = newEntry;
    } else {
      updated = [...classTeachers, newEntry];
    }

    localStorage.setItem('sms_rbac_class_teachers', JSON.stringify(updated));
    auditTrailService.addLog({
      action: 'ASSIGN_CLASS_TEACHER',
      category: 'RBAC',
      details: `শিক্ষক (ID: ${teacherId}) কে শ্রেণি '${classId}' এর শ্রেণি শিক্ষক হিসেবে নিয়োগ দেওয়া হয়েছে`,
      performedBy: 'অ্যাডমিন',
      status: 'SUCCESS'
    });
    window.dispatchEvent(new Event('storage'));
    triggerRbacAssignmentsCloudSync();
    return { success: true, message: `উক্ত শ্রেণির জন্য শ্রেণি শিক্ষক সফলভাবে নির্বাচন করা হয়েছে!` };
  }

  removeClassTeacher(id: string): { success: boolean; message: string } {
    const classTeachers = this.getClassTeachers();
    const target = classTeachers.find(ct => ct.id === id);
    const updated = classTeachers.filter(ct => ct.id !== id);
    localStorage.setItem('sms_rbac_class_teachers', JSON.stringify(updated));
    if (target) {
      auditTrailService.addLog({
        action: 'REMOVE_CLASS_TEACHER',
        category: 'RBAC',
        details: `শ্রেণি '${target.classId}' থেকে শ্রেণি শিক্ষক (ID: ${target.teacherId}) প্রত্যাহার করা হয়েছে`,
        performedBy: 'অ্যাডমিন',
        status: 'SUCCESS'
      });
    }
    window.dispatchEvent(new Event('storage'));
    triggerRbacAssignmentsCloudSync();
    return { success: true, message: 'শ্রেণি শিক্ষক নির্বাচন বাতিল করা হয়েছে!' };
  }

  // ---------------------------------------------------------------------------
  // 3. BACKEND OWNERSHIP AUTHORIZATION & VALIDATION LOGIC
  // ---------------------------------------------------------------------------

  /**
   * Resolves all possible identifier representations (ID, Phone, Name) for a given teacher
   */
  resolveTeacherIdentifiers(identifier: string): string[] {
    if (!identifier) return [];
    const teachers = this.getTeachers();
    const clean = identifier.trim().toLowerCase();
    const found = teachers.find(t => 
      (t.id && t.id.toLowerCase() === clean) ||
      (t.name && t.name.trim().toLowerCase() === clean) ||
      (t.phone && t.phone.trim().toLowerCase() === clean)
    );
    if (found) {
      return Array.from(new Set([found.id, found.phone, found.name, identifier].filter(Boolean)));
    }
    return [identifier];
  }

  /**
   * Get all subject assignments for a specific teacher, optionally filtered by classId
   */
  getTeacherAssignedSubjects(identifier: string, classId?: string): SubjectAssignment[] {
    if (!identifier) return [];
    const assignments = this.getSubjectAssignments();
    const validIds = this.resolveTeacherIdentifiers(identifier).map(id => id.toLowerCase().trim());
    
    return assignments.filter(a => {
      const matchTeacher = validIds.some(id => 
        a.teacherId.toLowerCase().trim() === id || 
        a.teacherId.toLowerCase().includes(id) || 
        id.includes(a.teacherId.toLowerCase())
      );
      const matchClass = !classId || a.classId === classId;
      return matchTeacher && matchClass;
    });
  }

  /**
   * Get all class teacher assignments for a specific teacher
   */
  getTeacherClassTeacherAssignments(identifier: string): ClassTeacherAssignment[] {
    if (!identifier) return [];
    const classTeachers = this.getClassTeachers();
    const validIds = this.resolveTeacherIdentifiers(identifier).map(id => id.toLowerCase().trim());

    return classTeachers.filter(ct => 
      validIds.some(id => 
        ct.teacherId.toLowerCase().trim() === id || 
        ct.teacherId.toLowerCase().includes(id) || 
        id.includes(ct.teacherId.toLowerCase())
      )
    );
  }

  /**
   * Normalize class/section strings so "8th-A", "8th - A", "9th-বিজ্ঞান" and "9th-Science" match reliably.
   */
  private normalizeClassSection(raw: string): { grade: string; branch: string; key: string } {
    const cleaned = String(raw || '').trim();
    const parts = cleaned.split(/\s*-\s*/).filter(Boolean);
    const rawGrade = (parts[0] || '').trim().toLowerCase();
    const rawBranch = (parts[1] || '').trim().toLowerCase();

    let grade = rawGrade;
    if (rawGrade === '6th' || rawGrade.includes('6') || rawGrade.includes('৬')) grade = '6th';
    else if (rawGrade === '7th' || rawGrade.includes('7') || rawGrade.includes('৭')) grade = '7th';
    else if (rawGrade === '8th' || rawGrade.includes('8') || rawGrade.includes('৮')) grade = '8th';
    else if (rawGrade === '9th' || rawGrade.includes('9') || rawGrade.includes('৯')) grade = '9th';
    else if (rawGrade === '10th' || rawGrade.includes('10') || rawGrade.includes('১০')) grade = '10th';

    let branch = rawBranch;
    const is9or10 = grade === '9th' || grade === '10th';
    if (is9or10) {
      if (rawBranch.includes('science') || rawBranch.includes('বিজ্ঞান') || rawBranch === 'a') branch = 'science';
      else if (rawBranch.includes('humanities') || rawBranch.includes('মানবিক') || rawBranch === 'b') branch = 'humanities';
      else if (rawBranch.includes('commerce') || rawBranch.includes('ব্যবসায়') || rawBranch.includes('ব্যবসায়') || rawBranch === 'c') branch = 'commerce';
    } else {
      if (rawBranch === 'a' || rawBranch.includes('ক')) branch = 'a';
      else if (rawBranch === 'b' || rawBranch.includes('খ')) branch = 'b';
      else if (rawBranch === 'c' || rawBranch.includes('গ')) branch = 'c';
    }

    return { grade, branch, key: branch ? `${grade}-${branch}` : grade };
  }

  /**
   * Check if a teacher is a designated Class Teacher for any class or a specific class
   */
  isTeacherClassTeacher(identifier: string, classId?: string): boolean {
    const list = this.getTeacherClassTeacherAssignments(identifier);
    if (!classId) return list.length > 0;
    const target = this.normalizeClassSection(classId);
    return list.some((ct) => {
      const assigned = this.normalizeClassSection(ct.classId);
      if (!target.branch || !assigned.branch) {
        return assigned.grade === target.grade;
      }
      return assigned.key === target.key;
    });
  }

  /**
   * BACKEND OWNERSHIP VALIDATION for Exam Mark Entry
   * Checks if teacher has permission to enter marks for target classId + subjectName
   */
  validateSubjectOwnership(identifier: string, classId: string, subjectName: string, academicYear: number = 2026): boolean {
    if (!identifier || !classId || !subjectName) return false;
    const assigned = this.getTeacherAssignedSubjects(identifier, classId);
    if (assigned.length === 0) return false;

    const targetSub = subjectName.trim().toLowerCase();
    return assigned.some(a => {
      const aSub = a.subjectId.trim().toLowerCase();
      if (aSub === targetSub) return true;
      if (aSub.includes(targetSub) || targetSub.includes(aSub)) return true;

      // ─── 1. Religion Subject Cross-Matching ───────────────────────
      // Handles cases where teacher is assigned "ইসলাম ও নৈতিক শিক্ষা" or "হিন্দুধর্ম ও নৈতিক শিক্ষা"
      // while curriculum/spreadsheet has "ধর্ম ও নৈতিক শিক্ষা" or vice versa.
      const isRelA = aSub.includes('ধর্ম') || aSub.includes('ইসলাম') || aSub.includes('হিন্দু') || aSub.includes('সনাতন') || aSub.includes('rel') || ['111', '112', '113', '114'].includes(aSub);
      const isRelTarget = targetSub.includes('ধর্ম') || targetSub.includes('ইসলাম') || targetSub.includes('হিন্দু') || targetSub.includes('সনাতন') || targetSub.includes('rel') || ['111', '112', '113', '114'].includes(targetSub);

      if (isRelA && isRelTarget) {
        // If either is generic religion ("ধর্ম ও নৈতিক শিক্ষা", "ধর্ম", "rel-111", "111"), allow any assigned religion teacher
        if (targetSub === 'ধর্ম ও নৈতিক শিক্ষা' || targetSub === 'ধর্ম' || targetSub === 'rel-111' || targetSub === '111' || targetSub.startsWith('rel-')) return true;
        if (aSub === 'ধর্ম ও নৈতিক শিক্ষা' || aSub === 'ধর্ম' || aSub === 'rel-111' || aSub === '111' || aSub.startsWith('rel-')) return true;

        // If both specify specific religion faith, match faith:
        const isMuslimA = aSub.includes('ইসলাম') || aSub.includes('মুসলিম');
        const isMuslimTarget = targetSub.includes('ইসলাম') || targetSub.includes('মুসলিম');
        if (isMuslimA && isMuslimTarget) return true;

        const isHinduA = aSub.includes('হিন্দু') || aSub.includes('সনাতন');
        const isHinduTarget = targetSub.includes('হিন্দু') || targetSub.includes('সনাতন');
        if (isHinduA && isHinduTarget) return true;
      }

      // ─── 2. Bengali Unicode & Alias Normalization ───────────────────
      // Normalize '২য়' (ya+hasant/nukta) vs '২য়' (ya-fola), '১ম', 'পত্র', spaces
      const cleanStr = (s: string) => s
        .replace(/\s+/g, '')
        .replace(/পত্র/g, '')
        .replace(/২য়/g, '২')
        .replace(/২য়/g, '২')
        .replace(/১ম/g, '১');

      const normA = cleanStr(aSub);
      const normT = cleanStr(targetSub);
      return normA === normT || normA.includes(normT) || normT.includes(normA);
    });
  }

  /**
   * BACKEND OWNERSHIP VALIDATION for Attendance Entry
   * Checks if teacher is the designated Class Teacher
   */
  validateClassTeacherOwnership(identifier: string, classId: string, academicYear: number = 2026): boolean {
    if (!identifier || !classId) return false;
    return this.isTeacherClassTeacher(identifier, classId);
  }

  // ---------------------------------------------------------------------------
  // 4. GRANULAR RBAC PERMISSION MATRIX (DENY-BY-DEFAULT)
  // ---------------------------------------------------------------------------

  /**
   * 1. Attendance: Class Teacher gets Full Access for assigned class;
   * Assistant Teacher gets Limited Access for their assigned subjects/periods.
   */
  canTakeClassAttendance(identifier: string, classId: string): boolean {
    return this.isTeacherClassTeacher(identifier, classId);
  }

  canTakePeriodAttendance(identifier: string, classId: string, subjectId: string): boolean {
    return this.validateSubjectOwnership(identifier, classId, subjectId) || this.isTeacherClassTeacher(identifier, classId);
  }

  /**
   * 2. Marks Entry: Both roles strictly limited to assigned (classId, subjectId)
   */
  canEditMarks(identifier: string, classId: string, subjectId: string): boolean {
    return this.validateSubjectOwnership(identifier, classId, subjectId);
  }

  /**
   * 3. Fee Info: View-only for Class Teacher (their own class only). Denied for assistant teachers.
   */
  canViewFeeInfo(identifier: string, classId: string): boolean {
    return this.isTeacherClassTeacher(identifier, classId);
  }

  /**
   * 4. Student Profile: Limited Edit (basic demographic/contact info only) for Class Teacher. Denied for others.
   */
  canEditStudentBasicProfile(identifier: string, classId: string): boolean {
    return this.isTeacherClassTeacher(identifier, classId);
  }

  /**
   * 5. Notices: View-only for all teachers. Creation restricted to Admin/Principal.
   */
  canViewNotices(identifier: string): boolean {
    return Boolean(identifier);
  }

  canCreateNotice(role?: string): boolean {
    return role === 'super_admin' || role === 'admin';
  }

  /**
   * 6. Routines: View for all teachers (own class + full school master routine).
   */
  canViewRoutine(identifier: string): boolean {
    return Boolean(identifier);
  }

  /**
   * 7. Leave Application: Create/Submit for all teachers to Head Teacher.
   */
  canSubmitLeave(identifier: string): boolean {
    return Boolean(identifier);
  }

  canApproveLeave(role?: string): boolean {
    return role === 'super_admin' || role === 'admin';
  }

  /**
   * 8. Result Consolidation & Tabulation Finalization: Restricted to Admin / Exam Controller
   */
  canConsolidateResults(role?: string): boolean {
    return role === 'super_admin' || role === 'admin';
  }

  /**
   * Get structured permission profile for UI and runtime checks
   */
  getTeacherPermissionProfile(identifier: string) {
    const isCT = this.isTeacherClassTeacher(identifier);
    const assignedCT = this.getTeacherClassTeacherAssignments(identifier);
    const assignedSubjects = this.getTeacherAssignedSubjects(identifier);

    return {
      teacherIdentifier: identifier,
      isClassTeacher: isCT,
      classTeacherClasses: assignedCT.map(c => c.classId),
      assignedSubjectCount: assignedSubjects.length,
      assignedSubjects,
      permissions: {
        attendance: isCT ? 'full_assigned_class' : 'period_only',
        marksEntry: 'assigned_subjects_only',
        feeInfo: isCT ? 'view_only_assigned_class' : 'none',
        studentProfileEdit: isCT ? 'basic_info_only' : 'none',
        notices: 'view_only',
        routines: 'view_all',
        leaveApplication: 'create_submit',
        resultConsolidation: 'denied'
      }
    };
  }

  /**
   * MARKS ENTRY INPUT VALIDATION:
   * Rule: obtained_marks <= full_marks AND obtained_marks >= 0
   */
  validateMarkPayload(payload: MarkEntryPayload): { valid: boolean; error?: string } {
    if (payload.obtainedMarks < 0) {
      return { valid: false, error: 'প্রাপ্ত নম্বর কখনো ঋণাত্মক (Negative) হতে পারে না!' };
    }
    if (payload.fullMarks <= 0) {
      return { valid: false, error: 'মোট নম্বর অবশ্যই ০ এর বেশি হতে হবে!' };
    }
    if (payload.obtainedMarks > payload.fullMarks) {
      return { valid: false, error: `প্রাপ্ত নম্বর (${payload.obtainedMarks}) কখনো মোট নম্বর (${payload.fullMarks}) এর চেয়ে বেশি হতে পারে না!` };
    }
    return { valid: true };
  }

  /**
   * UPDATE TEACHER PROFILE PHOTO
   */
  updateTeacherPhoto(teacherId: string, photoUrl: string): { success: boolean; message: string } {
    if (typeof window === 'undefined') return { success: false, message: 'Browser environment missing' };
    
    const teachers = this.getTeachers();
    const updated = teachers.map(t => t.id === teacherId ? { ...t, photoUrl } : t);

    localStorage.setItem('sms_rbac_teachers', JSON.stringify(updated));
    localStorage.setItem('sms_teachers_list', JSON.stringify(updated));
    window.dispatchEvent(new Event('storage'));

    return { success: true, message: 'শিক্ষকের ছবি সফলভাবে আপডেট করা হয়েছে!' };
  }

}

export const teacherRBACService = new TeacherRBACService();
