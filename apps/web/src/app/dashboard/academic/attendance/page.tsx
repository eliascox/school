'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { 
  UserCheck, 
  UserX, 
  Printer, 
  Calendar as CalendarIcon, 
  Filter, 
  Building2, 
  Send,
  PhoneCall,
  QrCode,
  Download,
  FileText,
  Globe,
  Search,
  X
} from 'lucide-react';
import { studentService } from '@/services/studentService';
import { teacherAuthService, UserSession } from '@/services/teacherAuthService';
import { teacherRBACService, ClassTeacherAssignment } from '@/services/teacherRBACService';
import { attendanceService, StudentAttendanceRecord } from '@/services/attendanceService';
import { smsService } from '@/services/smsService';
import { settingsService, type SchoolSettings } from '@/services/settingsService';
import { languageService } from '@/services/languageService';
import { confirmDialog, showToast } from '@/components/ui/ToastProvider';
import { QrAndBiometricAttendancePanel } from '@/components/attendance/QrAndBiometricAttendancePanel';
import { localDateKey } from '@/lib/dateUtils';
import { parseClassTeacherClassId } from '@/lib/teacherMobileUtils';
import { triggerProfessionalPrint } from '@/lib/printPdfUtils';
import { useAcademicSetupSync } from '@/lib/academicSetupSync';
import {
  type AttendancePrintLang,
  buildAttendanceExcelRows,
  formatAttendanceClassAndBranch,
  formatAttendanceDigits,
  formatAttendanceStatusLabel,
  getAttendanceInstitutionHeader,
  getAttendancePrintLabels,
} from '@/lib/attendancePrintUtils';

type AttendanceTab = 'register' | 'scanner' | 'absentee_panel' | 'reports';

export default function AttendancePage() {
  const [mounted, setMounted] = useState(false);
  const [session, setSession] = useState<UserSession | null>(null);
  const [myClassTeacherAssignments, setMyClassTeacherAssignments] = useState<ClassTeacherAssignment[]>([]);

  const [activeTab, setActiveTab] = useState<AttendanceTab>('register');
  const [selectedDate, setSelectedDate] = useState<string>(() => localDateKey());
  const [selectedGrade, setSelectedGrade] = useState<string>('6th');
  const { sectionsForGrade, sectionValuesForGrade, groupsForGrade } =
    useAcademicSetupSync(selectedGrade);
  const [selectedBranch, setSelectedBranch] = useState<string>('A');
  const [students, setStudents] = useState<StudentAttendanceRecord[]>([]);
  const [searchQuery, setSearchQuery] = useState<string>('');
  
  // Print Settings States (now inline inside tab)
  const [printScope, setPrintScope] = useState<'single' | 'all'>('single');
  const [printReportType, setPrintReportType] = useState<'all' | 'present' | 'absent'>('absent');
  const [printLang, setPrintLang] = useState<AttendancePrintLang>(() => languageService.getLanguage());
  const [schoolSettings, setSchoolSettings] = useState<SchoolSettings>(() =>
    settingsService.getSettings(),
  );
  
  const [saveSuccessMsg, setSaveSuccessMsg] = useState<boolean>(false);
  const [attendanceRevision, setAttendanceRevision] = useState<number>(0);

  // RBAC Session & Class Teacher Resolution
  useEffect(() => {
    const s = teacherAuthService.getSession();
    setSession(s);

    let urlGrade: string | null = null;
    let urlBranch: string | null = null;
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      urlGrade = params.get('grade');
      urlBranch = params.get('branch');
    }

    if (s?.role === 'teacher') {
      const teacherId = s.teacherId || s.teacherName || '';
      const ctAssignments = teacherRBACService.getTeacherClassTeacherAssignments(teacherId);
      setMyClassTeacherAssignments(ctAssignments);

      if (urlGrade && urlBranch) {
        setSelectedGrade(urlGrade);
        setSelectedBranch(urlBranch);
      } else if (ctAssignments.length > 0) {
        const parsed = parseClassTeacherClassId(ctAssignments[0].classId);
        setSelectedGrade(parsed.grade);
        setSelectedBranch(parsed.branch);
      }
    } else if (urlGrade) {
      setSelectedGrade(urlGrade);
      if (urlBranch) setSelectedBranch(urlBranch);
    }
  }, []);

  const classKey = `${selectedGrade}-${selectedBranch}`;
  const isClass9or10 = selectedGrade === '9th' || selectedGrade === '10th';

  const isAdminRole = session?.role === 'admin' || session?.role === 'super_admin';
  const isTeacherRole = session?.role === 'teacher';
  const teacherIdentifier = session?.teacherId || session?.teacherName || '';
  const isCurrentClassTeacher = isTeacherRole
    ? teacherRBACService.canTakeClassAttendance(teacherIdentifier, classKey)
    : isAdminRole;
  // 🛡️ Strict RBAC: Only Admin or the designated Class Teacher of the selected class can record attendance
  const canTakeAttendance = isAdminRole || isCurrentClassTeacher;

  useEffect(() => {
    if (isTeacherRole && printScope !== 'single') {
      setPrintScope('single');
    }
  }, [isTeacherRole, printScope]);

  useEffect(() => {
    if (selectedGrade === '9th' || selectedGrade === '10th') {
      const validBranches = groupsForGrade.map((g) => g.branch);
      if (!validBranches.includes(selectedBranch as 'Science' | 'Humanities' | 'Commerce')) {
        setSelectedBranch(groupsForGrade[0]?.branch || 'Science');
      }
    } else if (sectionValuesForGrade.length > 0 && !sectionValuesForGrade.includes(selectedBranch)) {
      setSelectedBranch(sectionValuesForGrade[0]);
    }
  }, [selectedGrade, selectedBranch, sectionValuesForGrade, groupsForGrade]);

  const branchNameBn = useMemo(() => {
    if (isClass9or10) {
      if (selectedBranch === 'Science' || selectedBranch === 'A' || selectedBranch === 'বিজ্ঞান') return 'বিজ্ঞান বিভাগ';
      if (selectedBranch === 'Humanities' || selectedBranch === 'B' || selectedBranch === 'মানবিক') return 'মানবিক বিভাগ';
      if (selectedBranch === 'Commerce' || selectedBranch === 'C' || selectedBranch === 'ব্যবসায়') return 'ব্যবসায় শিক্ষা বিভাগ';
      return selectedBranch;
    }
    if (selectedBranch === 'A') return 'A শাখা (ক)';
    if (selectedBranch === 'B') return 'B শাখা (খ)';
    if (selectedBranch === 'C') return 'C শাখা (গ)';
    return `${selectedBranch} শাখা`;
  }, [selectedBranch, isClass9or10]);

  // ─── DATA LOADING ───────────────────────────────────────────────────
  const loadAttendanceStudents = useCallback(() => {
    if (typeof window === 'undefined') return;
    const records = attendanceService.getAttendance(selectedDate, selectedGrade, selectedBranch);
    setStudents(records);
    setSaveSuccessMsg(false);
    setAttendanceRevision((prev) => prev + 1);
  }, [selectedGrade, selectedBranch, selectedDate]);

  useEffect(() => {
    setMounted(true);
    loadAttendanceStudents();
    const unsubSettings = settingsService.subscribe((next) => {
      if (next) setSchoolSettings(next);
    });
    const unsubLang = languageService.subscribe((next) => setPrintLang(next));
    return () => {
      unsubSettings();
      unsubLang();
    };
  }, [loadAttendanceStudents]);

  // Save current class attendance
  const saveAttendance = (updatedList: StudentAttendanceRecord[]) => {
    if (!canTakeAttendance) {
      showToast('শুধুমাত্র এই শ্রেণির দায়িত্বপ্রাপ্ত শ্রেণি শিক্ষক (Class Teacher) হাজিরা গ্রহণ করতে পারবেন!', 'error');
      return;
    }
    setStudents(updatedList);
    attendanceService.saveAttendance({
      date: selectedDate,
      grade: selectedGrade,
      branch: selectedBranch,
      records: updatedList,
      performedBy: session?.teacherName || (session?.role === 'admin' || session?.role === 'super_admin' ? 'অ্যাডমিন' : 'শিক্ষক')
    });
    setAttendanceRevision((prev) => prev + 1);
    setSaveSuccessMsg(true);
    setTimeout(() => setSaveSuccessMsg(false), 3000);
  };

  // Toggle status for a student
  const handleStatusChange = (id: string, newStatus: 'Present' | 'Absent' | 'Leave') => {
    const updated = students.map(st => st.id === id ? { ...st, status: newStatus, reason: newStatus === 'Present' ? '' : st.reason } : st);
    saveAttendance(updated);
  };

  // Update reason comment
  const handleReasonChange = (id: string, reasonText: string) => {
    const updated = students.map(st => st.id === id ? { ...st, reason: reasonText } : st);
    saveAttendance(updated);
  };

  // Mark all students present or absent
  const handleMarkAll = (status: 'Present' | 'Absent') => {
    const updated = students.map(st => ({ ...st, status, reason: '' }));
    saveAttendance(updated);
  };

  const formatBranchName = useCallback((grade: string, branch: string) => {
    const is9or10 = grade === '9th' || grade === '10th' || grade.includes('9') || grade.includes('10') || grade.includes('৯') || grade.includes('১০');
    if (is9or10) {
      if (branch === 'Science' || branch === 'A' || branch === 'বিজ্ঞান') return 'বিজ্ঞান বিভাগ';
      if (branch === 'Humanities' || branch === 'B' || branch === 'মানবিক') return 'মানবিক বিভাগ';
      if (branch === 'Commerce' || branch === 'C' || branch === 'ব্যবসায়') return 'ব্যবসায় শিক্ষা বিভাগ';
      return branch.includes('বিভাগ') ? branch : `${branch} বিভাগ`;
    } else {
      if (branch === 'A' || branch === 'Section A') return 'A শাখা (ক)';
      if (branch === 'B' || branch === 'Section B') return 'B শাখা (খ)';
      if (branch === 'C' || branch === 'Section C') return 'C শাখা (গ)';
      return branch.includes('শাখা') ? branch : `${branch} শাখা`;
    }
  }, []);

  // ─── CENTRAL ABSENTEE PANEL GATHERING (lazy: skip scanning 36+ keys while on register/scanner tabs) ──
  const centralAbsenteeList = useMemo(() => {
    if (
      attendanceRevision < 0 ||
      (activeTab !== 'absentee_panel' && !(activeTab === 'reports' && printScope === 'all'))
    ) {
      return [];
    }
    return attendanceService.getAllAbsenteesForDate(selectedDate);
  }, [activeTab, printScope, selectedDate, attendanceRevision]);

  // Main marked list search filter
  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return students;
    const digitsOnly = q.replace(/[^0-9]/g, '');
    return students.filter(st =>
      st.name.toLowerCase().includes(q) ||
      st.roll.toLowerCase().includes(q) ||
      st.mobile.includes(q) ||
      (digitsOnly.length >= 3 && st.mobile.replace(/[^0-9]/g, '').includes(digitsOnly))
    );
  }, [students, searchQuery]);

  const presentCount = students.filter(s => s.status === 'Present').length;
  const absentCount = students.filter(s => s.status === 'Absent').length;
  const leaveCount = students.filter(s => s.status === 'Leave').length;
  const totalCount = students.length;

  const gradeNameBn = selectedGrade === '6th' ? '৬ষ্ঠ শ্রেণি' : selectedGrade === '7th' ? '৭ম শ্রেণি' : selectedGrade === '8th' ? '৮ম শ্রেণি' : selectedGrade === '9th' ? '৯ম শ্রেণি' : '১০ম শ্রেণি';

  // Printable students logic helper inside inline preview
  const printableList = useMemo(() => {
    // 🛡️ Teachers (and non-admins) are strictly restricted to single-class report only
    if (!isAdminRole || printScope === 'single') {
      if (printReportType === 'absent') {
        return students.filter(s => s.status === 'Absent' || s.status === 'Leave');
      } else if (printReportType === 'present') {
        return students.filter(s => s.status === 'Present');
      } else {
        return students;
      }
    }

    // 1. All Classes Report (Admin Only)
    if (printScope === 'all') {
      if (printReportType === 'absent') {
        return centralAbsenteeList.filter(s => s.status === 'Absent' || s.status === 'Leave');
      } else if (printReportType === 'present') {
        const list: StudentAttendanceRecord[] = [];
        const activePool = studentService
          .getAllStudents()
          .filter((s) => !studentService.isTcStudent(s) || (Boolean(s.tcDate) && selectedDate < String(s.tcDate)));
        activePool.forEach((s) => {
          const isAbsent = centralAbsenteeList.some(abs => abs.id === s.id);
          if (!isAbsent) {
            list.push({
              id: s.id,
              roll: s.roll,
              name: s.name,
              grade: s.grade,
              branch: s.group || s.section || 'A',
              guardian: s.guardian || s.fatherName || 'অভিভাবক',
              mobile: s.mobile || '01800000000',
              status: 'Present'
            });
          }
        });
        return list;
      } else {
        return studentService
          .getAllStudents()
          .filter((s) => !studentService.isTcStudent(s) || (Boolean(s.tcDate) && selectedDate < String(s.tcDate)))
          .map(s => ({
          id: s.id,
          roll: s.roll,
          name: s.name,
          grade: s.grade,
          branch: s.group || s.section || 'A',
          guardian: s.guardian || s.fatherName || 'অভিভাবক',
          mobile: s.mobile || '01800000000',
          status: centralAbsenteeList.find(abs => abs.id === s.id)?.status || 'Present',
          reason: centralAbsenteeList.find(abs => abs.id === s.id)?.reason
        }));
      }
    }

    return students;
  }, [isAdminRole, printScope, printReportType, students, centralAbsenteeList, selectedDate]);

  if (!mounted) return null;

  return (
    <div className="w-full space-y-5 pb-16 font-sans text-slate-900 dark:text-white" suppressHydrationWarning>
      
      {/* TOP ACTIONS & STATS ROW (Clean & Compact) */}
      <div className="space-y-4 print:hidden">
        <div className="flex justify-end">
          <button
            onClick={() => setActiveTab('reports')}
            className="px-4 py-2 bg-[#0B5D3B] hover:bg-[#08492e] text-white rounded-xl font-black text-xs transition flex items-center gap-1.5 cursor-pointer shadow-xs"
          >
            <Printer size={15} />
            হাজিরা স্লিপ ও রিপোর্ট প্রিন্ট
          </button>
        </div>

        {/* Dynamic Mini counters in clean white cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs text-center">
            <span className="text-xl font-black text-slate-900 dark:text-white font-mono leading-none block">{totalCount} জন</span>
            <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mt-1">শ্রেণির মোট শিক্ষার্থী</p>
          </div>
          <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800/60 shadow-xs text-center">
            <span className="text-xl font-black text-emerald-700 dark:text-emerald-300 font-mono leading-none block">{presentCount} জন</span>
            <p className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 mt-1">আজকের উপস্থিত (Present)</p>
          </div>
          <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-800/60 shadow-xs text-center">
            <span className="text-xl font-black text-rose-700 dark:text-rose-300 font-mono leading-none block">{absentCount + leaveCount} জন</span>
            <p className="text-[11px] font-bold text-rose-600 dark:text-rose-400 mt-1">অনুপস্থিত ও ছুটি</p>
          </div>
          <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800/60 shadow-xs text-center">
            <span className="text-xl font-black text-[#0B5D3B] dark:text-emerald-300 font-mono leading-none block">{centralAbsenteeList.length} জন</span>
            <p className="text-[11px] font-bold text-[#0B5D3B] dark:text-emerald-400 mt-1">সর্বমোট অনুপস্থিত</p>
          </div>
        </div>
      </div>

      {/* ─── TAB NAVIGATION ─────────────────────────────────────── */}
      <div className="bg-slate-200/60 dark:bg-slate-800/60 rounded-2xl border border-slate-200 dark:border-slate-800 p-1.5 shadow-sm print:hidden flex items-center justify-between flex-wrap gap-2">
        <div className="flex items-center gap-1.5 overflow-x-auto">
          <button
            onClick={() => setActiveTab('register')}
            className={`px-4 py-2.5 rounded-xl transition cursor-pointer flex items-center gap-2 text-xs font-bold ${
              activeTab === 'register' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm border border-slate-200/80 dark:border-slate-800 font-black' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <UserCheck size={15} />
            <span>১. হাজিরা গ্রহণ করুন (Mark Attendance)</span>
          </button>

          <button
            onClick={() => setActiveTab('scanner')}
            className={`px-4 py-2.5 rounded-xl transition cursor-pointer flex items-center gap-2 text-xs font-bold shrink-0 ${
              activeTab === 'scanner' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm border border-slate-200/80 dark:border-slate-800 font-black' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <QrCode size={15} />
            <span>QR / বায়োমেট্রিক স্ক্যানার</span>
          </button>

          <button
            onClick={() => setActiveTab('absentee_panel')}
            className={`px-4 py-2.5 rounded-xl transition cursor-pointer flex items-center gap-2 text-xs font-bold ${
              activeTab === 'absentee_panel' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm border border-slate-200/80 dark:border-slate-800 font-black' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <UserX size={15} />
            <span>২. অনুপস্থিত কেন্দ্রীয় প্যানেল</span>
          </button>

          <button
            onClick={() => setActiveTab('reports')}
            className={`px-4 py-2.5 rounded-xl transition cursor-pointer flex items-center gap-2 text-xs font-bold ${
              activeTab === 'reports' ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm border border-slate-200/80 dark:border-slate-800 font-black' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Printer size={15} />
            <span>৩. হাজিরা রিপোর্ট ও প্রিন্ট</span>
          </button>
        </div>

        {/* Date Selector */}
        <div className="flex items-center gap-2 text-xs font-bold print:hidden">
          <div className="flex items-center gap-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-3 py-1.5 rounded-xl">
            <CalendarIcon size={13} className="text-slate-400" />
            <input type="date" value={selectedDate} onChange={(e) => setSelectedDate(e.target.value)} className="bg-transparent border-none outline-none font-mono" />
          </div>
        </div>
      </div>

      {/* ══════════════════════════════════════════════════════════ */}
      {/* TAB 1: হাজিরা গ্রহণ রেজিস্টার                             */}
      {/* ══════════════════════════════════════════════════════════ */}
      {activeTab === 'register' && (
        <div className="space-y-4">

          {!canTakeAttendance && !isTeacherRole && (
            <div className="p-4 rounded-3xl border border-rose-200 dark:border-rose-800/60 bg-rose-50 dark:bg-rose-950/50 text-rose-900 dark:text-rose-200 text-xs font-bold print:hidden">
              ⚠️ অনুগ্রহ করে অ্যাডমিন বা শ্রেণি শিক্ষক অ্যাকাউন্ট দিয়ে লগইন করুন — অনুমোদন ছাড়া উপস্থিতি পরিবর্তন সংরক্ষণ করা যাবে না।
            </div>
          )}

          {/* 🛡️ CLASS TEACHER STATUS BANNER FOR LOGGED-IN TEACHERS */}
          {isTeacherRole && (
            <div className={`p-4 rounded-3xl border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-xs print:hidden ${
              isCurrentClassTeacher
                ? 'bg-gradient-to-r from-teal-50 dark:from-teal-950/50 to-emerald-50 dark:to-emerald-950/40 border-teal-200 dark:border-teal-800/60 text-teal-950 dark:text-teal-200'
                : 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800/60 text-amber-950 dark:text-amber-200'
            }`}>
              <div className="flex items-center gap-2.5">
                <div className={`w-8 h-8 rounded-xl flex items-center justify-center font-bold shrink-0 ${
                  isCurrentClassTeacher ? 'bg-teal-600 text-white' : 'bg-amber-500 text-white'
                }`}>
                  <UserCheck size={18} />
                </div>
                <div>
                  <strong className="text-xs font-black block">
                    {isCurrentClassTeacher
                      ? `👑 আপনি ${gradeNameBn} (${branchNameBn})-এর দায়িত্বপ্রাপ্ত শ্রেণি শিক্ষক (Class Teacher)`
                      : myClassTeacherAssignments.length > 0
                      ? `🔒 শুধুমাত্র দেখার মোড — আপনি ${myClassTeacherAssignments[0].classId}-এর শ্রেণি শিক্ষক।`
                      : `🔒 হাজিরা গ্রহণের অনুমতি নেই — আপনি কোনো শ্রেণির শ্রেণি শিক্ষক নন।`}
                  </strong>
                  <p className="text-[11px] opacity-80 mt-0.5">
                    {isCurrentClassTeacher
                      ? 'শিক্ষার্থীদের উপস্থিতি/অনুপস্থিতি নির্ধারণ করে লাইভ অটো-সেভ করুন।'
                      : 'শুধুমাত্র নির্ধারিত শ্রেণি শিক্ষক তাঁর নিজ শ্রেণির হাজিরা গ্রহণ ও পরিবর্তন করতে পারবেন।'}
                  </p>
                </div>
              </div>

              {myClassTeacherAssignments.length > 0 && !isCurrentClassTeacher && (
                <button
                  type="button"
                  onClick={() => {
                    const parsed = parseClassTeacherClassId(myClassTeacherAssignments[0].classId);
                    setSelectedGrade(parsed.grade);
                    setSelectedBranch(parsed.branch);
                  }}
                  className="px-3.5 py-1.5 bg-teal-600 hover:bg-teal-700 text-white font-black text-[11px] rounded-xl shadow-xs transition shrink-0 cursor-pointer"
                >
                  আপনার নির্ধারিত শ্রেণিতে যান →
                </button>
              )}
            </div>
          )}
          
          {/* Selection controls */}
          <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-slate-200/90 dark:border-slate-800 shadow-sm grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs font-bold print:hidden">
            <div>
              <label htmlFor="df-a6e7d1-1" className="block text-slate-500 dark:text-slate-400 mb-1">শ্রেণি নির্বাচন (Grade)</label>
              <select id="df-a6e7d1-1" value={selectedGrade} onChange={(e) => setSelectedGrade(e.target.value)}
                className="w-full p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl outline-none cursor-pointer focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20">
                <option value="6th">৬ষ্ঠ শ্রেণি (Class 6)</option>
                <option value="7th">৭ম শ্রেণি (Class 7)</option>
                <option value="8th">৮ম শ্রেণি (Class 8)</option>
                <option value="9th">৯ম শ্রেণি (Class 9)</option>
                <option value="10th">১০ম শ্রেণি (Class 10)</option>
              </select>
            </div>
            
            <div>
              <label htmlFor="df-a6e7d1-2" className="block text-slate-500 dark:text-slate-400 mb-1">
                {isClass9or10 ? 'বিভাগ / সেকশন (Department / Group)' : 'শাখা / সেকশন (Section)'}
              </label>
              <select id="df-a6e7d1-2" value={selectedBranch} onChange={(e) => setSelectedBranch(e.target.value)}
                className="w-full p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl outline-none cursor-pointer font-extrabold text-slate-900 dark:text-white focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20">
                {isClass9or10
                  ? groupsForGrade.map((grp) => (
                      <option key={grp.branch} value={grp.branch}>
                        {grp.fullLabel}
                      </option>
                    ))
                  : sectionsForGrade.map((sec) => (
                      <option key={sec.id} value={sec.value}>
                        {sec.label}
                      </option>
                    ))}
              </select>
            </div>
          </div>

          {/* Main mark attendance sheet */}
          <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4 print:hidden">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3 className="font-extrabold text-slate-900 dark:text-white text-sm">
                  {gradeNameBn} ({branchNameBn}) - হাজিরা শীট
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">তারিখ: {selectedDate} • মোট: {students.length} জন (দেখানো হচ্ছে: {filteredStudents.length} জন)</p>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <div className="relative flex-1 sm:flex-initial min-w-[190px]">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400 pointer-events-none" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="রোল / নাম / ফোন খুঁজুন..."
                    aria-label="হাজিরা তালিকায় রোল, নাম বা ফোন খুঁজুন"
                    className="w-full min-h-[40px] pl-8 pr-8 py-1.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-semibold text-slate-900 dark:text-white placeholder:text-slate-500 dark:placeholder:text-slate-400 outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="সার্চ মুছুন"
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>
                <button type="button" disabled={!canTakeAttendance} onClick={() => handleMarkAll('Present')} className="min-h-[40px] px-3 py-1.5 bg-emerald-50 dark:bg-emerald-950/50 text-[#0B5D3B] dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-800/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 rounded-xl font-bold text-[11px] transition disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer">
                  ✓ সকলকে উপস্থিত দেখান
                </button>
                <button type="button" disabled={!canTakeAttendance} onClick={() => handleMarkAll('Absent')} className="min-h-[40px] px-3 py-1.5 bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200/70 dark:border-rose-800/60 hover:bg-rose-100 dark:hover:bg-rose-900/40 rounded-xl font-bold text-[11px] transition disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer">
                  ✗ সকলকে অনুপস্থিত দেখান
                </button>
              </div>
            </div>

            {saveSuccessMsg && (
              <div className="p-3 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-200 rounded-xl text-xs font-bold">
                উপস্থিতি রেকর্ড সফলভাবে সংরক্ষণ করা হয়েছে!
              </div>
            )}

            {/* Students checklist */}
            <div className="space-y-2">
              {filteredStudents.length === 0 ? (
                <p className="p-8 text-center text-slate-400 font-bold text-xs">কোনো শিক্ষার্থী পাওয়া যায়নি।</p>
              ) : (
                filteredStudents.map((st) => (
                  <div key={st.id} className={`p-3 rounded-2xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs ${
                    st.status === 'Present' ? 'border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/10 dark:bg-emerald-950/50' :
                    st.status === 'Absent' ? 'border-rose-200 dark:border-rose-800/60 bg-rose-50/10 dark:bg-rose-950/50' : 'border-amber-200 dark:border-amber-800/60 bg-amber-50/10 dark:bg-amber-950/50'
                  }`}>
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-xl bg-slate-900 text-white font-mono font-black text-xs flex items-center justify-center">
                        {st.roll}
                      </div>
                      <div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <strong className="font-extrabold text-slate-900 dark:text-white">{st.name}</strong>
                          {(st.verificationMethod === 'qr' || st.verificationMethod === 'biometric') && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/70 text-[#0B5D3B] dark:text-emerald-300 font-mono text-[11px] font-black">
                              {st.verificationMethod === 'biometric' ? 'BIO' : 'QR'}
                              {st.checkInTime ? ` ${st.checkInTime}` : ''}
                              {st.checkOutTime ? `→${st.checkOutTime}` : ''}
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 font-semibold">পিতা/অভিভাবক: {st.guardian} | {st.mobile}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 self-stretch sm:self-auto justify-end">
                      <button type="button" disabled={!canTakeAttendance} onClick={() => handleStatusChange(st.id, 'Present')}
                        className={`flex-1 sm:flex-initial min-h-[42px] sm:min-h-[34px] px-3 py-1.5 rounded-lg text-[11px] font-bold transition disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer ${
                          st.status === 'Present' ? 'bg-[#0B5D3B] text-white shadow-sm font-black' : 'bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}>
                        উপস্থিত
                      </button>
                      <button type="button" disabled={!canTakeAttendance} onClick={() => handleStatusChange(st.id, 'Absent')}
                        className={`flex-1 sm:flex-initial min-h-[42px] sm:min-h-[34px] px-3 py-1.5 rounded-lg text-[11px] font-bold transition disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer ${
                          st.status === 'Absent' ? 'bg-rose-600 text-white shadow-sm font-black' : 'bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}>
                        অনুপস্থিত
                      </button>
                      <button type="button" disabled={!canTakeAttendance} onClick={() => handleStatusChange(st.id, 'Leave')}
                        className={`flex-1 sm:flex-initial min-h-[42px] sm:min-h-[34px] px-3 py-1.5 rounded-lg text-[11px] font-bold transition disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer ${
                          st.status === 'Leave' ? 'bg-amber-500 text-slate-950 shadow-sm font-black' : 'bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}>
                        ছুটি
                      </button>
                    </div>

                    {(st.status === 'Absent' || st.status === 'Leave') && (
                      <div className="w-full sm:w-auto flex items-center gap-1 border-t sm:border-t-0 pt-2 sm:pt-0">
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 font-bold uppercase shrink-0">কারণ:</span>
                        <input type="text" disabled={!canTakeAttendance} value={st.reason || ''} onChange={(e) => handleReasonChange(st.id, e.target.value)}
                          placeholder="অনুপস্থিতির কারণ..." className="w-full sm:w-36 p-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded text-[11px] disabled:opacity-50 focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20" />
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════ */}
      {/* TAB: QR / বায়োমেট্রিক স্ক্যানার                          */}
      {/* ══════════════════════════════════════════════════════════ */}
      {activeTab === 'scanner' && (
        <QrAndBiometricAttendancePanel
          selectedDate={selectedDate}
          selectedGrade={selectedGrade}
          selectedBranch={selectedBranch}
          performedBy={session?.teacherName || (session?.role === 'admin' || session?.role === 'super_admin' ? 'অ্যাডমিন' : 'শিক্ষক')}
          canTakeAttendance={canTakeAttendance}
          onAttendanceUpdated={loadAttendanceStudents}
        />
      )}

      {/* ══════════════════════════════════════════════════════════ */}
      {/* TAB 2: অনুপস্থিত কেন্দ্রীয় প্যানেল                          */}
      {/* ══════════════════════════════════════════════════════════ */}
      {activeTab === 'absentee_panel' && (
        <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4 print:hidden">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
            <div>
              <h3 className="font-extrabold text-slate-900 dark:text-white text-sm flex items-center gap-2">
                <UserX size={16} className="text-rose-600 dark:text-rose-400" />
                অনুপস্থিত ও ছুটিপ্রাপ্ত শিক্ষার্থীদের কেন্দ্রীয় প্যানেল
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">বিদ্যালয়ের সকল ক্লাসের আজকের ({selectedDate}) অনুপস্থিতির তালিকা।</p>
            </div>
            
            <div className="flex flex-wrap items-center gap-2">
              {centralAbsenteeList.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={async () => {
                      const absentOnly = centralAbsenteeList.filter((s) => s.status === 'Absent');
                      const validCount = absentOnly.filter((s) => s.mobile && s.mobile.replace(/\D/g, '').length >= 11).length;
                      const ok = await confirmDialog({
                        title: 'অভিভাবকদের অনুপস্থিতির SMS পাঠাবেন?',
                        message: `${selectedDate} তারিখে মোট ${absentOnly.length} জন অনুপস্থিত শিক্ষার্থীর মধ্যে ${validCount} জন অভিভাবকের বৈধ মোবাইল নম্বরে SMS সতর্কবার্তা পাঠানো হবে।`,
                        confirmLabel: 'নিশ্চিত ও SMS পাঠান',
                      });
                      if (!ok) return;
                      const settings = settingsService.getSettings();
                      const res = await attendanceService.dispatchAbsentAlerts({
                        date: selectedDate,
                        absentees: absentOnly,
                        sendSms: true,
                        sendPush: true,
                        schoolName: settings.schoolName || 'স্মার্ট স্কুল',
                        performedBy: session?.teacherName || session?.role,
                      });
                      showToast(res.message, res.smsSentCount > 0 ? 'success' : 'warning');
                    }}
                    className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-black transition flex items-center gap-1.5 cursor-pointer"
                  >
                    <Send size={13} /> অভিভাবককে অনুপস্থিতি এলার্ট SMS
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      const absentOnly = centralAbsenteeList.filter((s) => s.status === 'Absent');
                      const validCount = absentOnly.filter((s) => s.mobile && s.mobile.replace(/\D/g, '').length >= 11).length;
                      const smsCfg = smsService.getConfig();
                      const voiceCode = (
                        smsCfg.defaultAbsentVoiceCode ||
                        smsCfg.voicePresets?.[0]?.voiceCode ||
                        ''
                      ).trim();
                      if (!voiceCode) {
                        showToast(
                          'অনুপস্থিতি ভয়েস কোড (voicecode) সেট করা নেই। ড্যাশবোর্ড → SMS ও ভয়েস → অ্যাক্টিভ গেটওয়ে সেটিংসে অনুমোদিত Voice Code সংরক্ষণ করুন।',
                          'warning',
                        );
                        return;
                      }
                      const ok = await confirmDialog({
                        title: 'অনুপস্থিত শিক্ষার্থীদের বাল্ক ভয়েস কল (IVR) পাঠাবেন?',
                        message: `${selectedDate} তারিখে ${absentOnly.length} জন অনুপস্থিত শিক্ষার্থীর মধ্যে ${validCount} জন অভিভাবকের বৈধ নম্বরে Voice Code "${voiceCode}" দিয়ে অটোমেটেড ভয়েস কল পাঠানো হবে।`,
                        confirmLabel: 'বাল্ক ভয়েস কল পাঠান',
                      });
                      if (!ok) return;
                      const settings = settingsService.getSettings();
                      const res = await attendanceService.dispatchAbsentVoiceCalls({
                        date: selectedDate,
                        absentees: absentOnly,
                        voiceCode,
                        schoolName: settings.schoolName || 'স্মার্ট স্কুল',
                        performedBy: session?.teacherName || session?.role,
                      });
                      showToast(res.message, res.success ? 'success' : 'error');
                    }}
                    className="px-4 py-2 bg-[#0B5D3B] hover:bg-[#08492e] text-white rounded-xl text-xs font-black transition flex items-center gap-1.5 cursor-pointer"
                  >
                    <PhoneCall size={13} /> বাল্ক ভয়েস কল (IVR)
                  </button>
                </>
              )}
              <button
                onClick={() => {
                  setPrintScope(isTeacherRole ? 'single' : 'all');
                  setPrintReportType('absent');
                  setActiveTab('reports');
                }}
                className="px-4 py-2 bg-slate-900 text-white rounded-xl text-xs font-bold hover:bg-slate-800 transition flex items-center gap-1 cursor-pointer"
              >
                <Printer size={13} /> {isTeacherRole ? `${gradeNameBn} অনুপস্থিত তালিকা প্রিন্ট` : 'সম্পূর্ণ অনুপস্থিত তালিকা প্রিন্ট সেটিংস'}
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white font-extrabold border-b border-slate-200 dark:border-slate-800 uppercase text-[11px]">
                  <th className="p-2.5">শ্রেণি ও শাখা</th>
                  <th className="p-2.5">রোল</th>
                  <th className="p-2.5">শিক্ষার্থীর নাম</th>
                  <th className="p-2.5">অভিভাবক ও মোবাইল</th>
                  <th className="p-2.5 text-center">স্ট্যাটাস</th>
                  <th className="p-2.5">কারণ / মন্তব্য</th>
                  <th className="p-2.5 text-center">অ্যাকশন</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-medium">
                {centralAbsenteeList.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-8 text-center text-slate-400 font-semibold">আজকে কোনো শিক্ষার্থী অনুপস্থিত নেই!</td>
                  </tr>
                ) : (
                  centralAbsenteeList.map((st) => {
                    const gradeName = st.grade === '6th' ? '৬ষ্ঠ শ্রেণি' : st.grade === '7th' ? '৭ম শ্রেণি' : st.grade === '8th' ? '৮ম শ্রেণি' : st.grade === '9th' ? '৯ম শ্রেণি' : '১০ম শ্রেণি';
                    return (
                      <tr key={st.id} className="hover:bg-slate-50 dark:hover:bg-slate-800 transition text-[11px]">
                        <td className="p-2.5 font-bold text-slate-900 dark:text-white">{gradeName} ({formatBranchName(st.grade, st.branch)})</td>
                        <td className="p-2.5 font-mono font-bold text-[#0B5D3B] dark:text-emerald-300">#{st.roll}</td>
                        <td className="p-2.5 font-black text-slate-900 dark:text-white">{st.name}</td>
                        <td className="p-2.5">
                          <span className="font-semibold block">{st.guardian}</span>
                          <span className="font-mono text-[11px] text-slate-400">{st.mobile}</span>
                        </td>
                        <td className="p-2.5 text-center">
                          <span className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                            st.status === 'Absent' ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-100 dark:border-rose-800/60' : 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-100 dark:border-amber-800/60'
                          }`}>
                            {st.status === 'Absent' ? 'অনুপস্থিত' : 'ছুটি'}
                          </span>
                        </td>
                        <td className="p-2.5 text-slate-600 dark:text-slate-400 italic">{st.reason || 'উল্লেখ নেই'}</td>
                        <td className="p-2.5 text-center">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={async () => {
                                if (!st.mobile || st.mobile.replace(/\D/g, '').length < 11) {
                                  showToast('এই শিক্ষার্থীর বৈধ অভিভাবক মোবাইল নম্বর নেই।', 'warning');
                                  return;
                                }
                                const schoolName = settingsService.getSettings().schoolName || 'বিদ্যালয়';
                                const res = await smsService.sendSMS({
                                  recipient: st.mobile,
                                  recipientName: st.guardian || st.name,
                                  message: `${schoolName}: সম্মানিত অভিভাবক, আজ (${selectedDate}) আপনার সন্তান ${st.name} (শ্রেণি: ${gradeName}, রোল: ${st.roll}) বিদ্যালয়ে অনুপস্থিত রয়েছে।`,
                                });
                                showToast(
                                  res.sentCount > 0
                                    ? `${st.guardian || st.name} (${st.mobile}) নম্বরে অনুপস্থিতি SMS পাঠানো হয়েছে!`
                                    : res.errorMessage || 'SMS পাঠাতে ব্যর্থ হয়েছে।',
                                  res.sentCount > 0 ? 'success' : 'error',
                                );
                              }}
                              className="px-2.5 py-1 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 border border-emerald-200 dark:border-emerald-800/60 text-[#0B5D3B] dark:text-emerald-300 text-[11px] font-bold rounded-lg transition cursor-pointer"
                            >
                              SMS
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                const smsCfg = smsService.getConfig();
                                const voiceCode = (
                                  smsCfg.defaultAbsentVoiceCode ||
                                  smsCfg.voicePresets?.[0]?.voiceCode ||
                                  ''
                                ).trim();
                                if (!voiceCode) {
                                  showToast(
                                    'ভয়েস কোড সেট করা নেই। SMS ও ভয়েস → অ্যাক্টিভ গেটওয়ে সেটিংসে Voice Code দিন।',
                                    'warning',
                                  );
                                  return;
                                }
                                const schoolName = settingsService.getSettings().schoolName || 'বিদ্যালয়';
                                const res = await attendanceService.dispatchAbsentVoiceCalls({
                                  date: selectedDate,
                                  absentees: [st],
                                  voiceCode,
                                  schoolName,
                                  performedBy: session?.teacherName || session?.role,
                                });
                                showToast(res.message, res.success ? 'success' : 'error');
                              }}
                              className="px-2.5 py-1 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 border border-emerald-200 dark:border-emerald-800/60 text-[#0B5D3B] dark:text-emerald-300 text-[11px] font-bold rounded-lg transition cursor-pointer inline-flex items-center gap-1"
                            >
                              <PhoneCall size={11} /> ভয়েস
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════ */}
      {/* TAB 3: হাজিরা রিপোর্ট ও প্রিন্ট (INLINE INTEGRATED PAGE)    */}
      {/* ══════════════════════════════════════════════════════════ */}
      {activeTab === 'reports' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          
          {/* Report configuration card */}
          <div className="bg-white dark:bg-slate-900 p-5 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4 text-xs font-bold print:hidden">
            <h3 className="font-extrabold text-slate-900 dark:text-white text-sm flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-2">
              <Filter size={15} className="text-[#0B5D3B] dark:text-emerald-400" />
              রিপোর্ট প্রিন্ট সেটিংস
            </h3>

            {/* Scope selection */}
            <div className="space-y-1.5">
              <label className="block text-slate-500 dark:text-slate-400">রিপোর্ট পরিসর (Scope)</label>
              {isAdminRole ? (
                <div className="grid grid-cols-2 gap-1 bg-slate-50 dark:bg-slate-950 p-1 rounded-xl">
                  <button type="button" onClick={() => setPrintScope('single')}
                    className={`py-1.5 rounded-lg text-center transition cursor-pointer ${
                      printScope === 'single' ? 'bg-slate-900 text-white shadow-sm font-black' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}>
                    শুধু {gradeNameBn}
                  </button>
                  <button type="button" onClick={() => setPrintScope('all')}
                    className={`py-1.5 rounded-lg text-center transition cursor-pointer ${
                      printScope === 'all' ? 'bg-slate-900 text-white shadow-sm font-black' : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}>
                    সকল শ্রেণির হাজিরা
                  </button>
                </div>
              ) : (
                <div className="p-3 bg-emerald-50/90 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-2xl flex items-center justify-between shadow-2xs">
                  <div>
                    <span className="font-black text-emerald-950 dark:text-emerald-200 text-xs block">
                      শুধু {gradeNameBn} ({branchNameBn})
                    </span>
                    <span className="text-[11px] text-[#0B5D3B] dark:text-emerald-400 font-medium">
                      🔒 শ্রেণি শিক্ষক: শুধুমাত্র আপনার বরাদ্দকৃত শ্রেণির হাজিরা রিপোর্ট অনুমোদিত
                    </span>
                  </div>
                  <span className="px-2.5 py-1 bg-[#0B5D3B] text-white text-[11px] font-black rounded-lg shrink-0">
                    শ্রেণি শিক্ষক
                  </span>
                </div>
              )}
            </div>

            {/* Report type selector */}
            <div className="space-y-1.5">
              <label htmlFor="df-a6e7d1-3" className="block text-slate-500 dark:text-slate-400">তালিকার ধরণ</label>
              <select id="df-a6e7d1-3" value={printReportType} onChange={(e) => setPrintReportType(e.target.value as 'all' | 'present' | 'absent')}
                className="w-full p-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl outline-none cursor-pointer focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15 dark:focus:border-emerald-400 dark:focus:ring-emerald-400/20">
                <option value="absent">অনুপস্থিত ও ছুটিপ্রাপ্ত তালিকা</option>
                <option value="present">উপস্থিত শিক্ষার্থীদের তালিকা</option>
                <option value="all">সম্পূর্ণ দৈনিক হাজিরা রেজিস্টার</option>
              </select>
            </div>

            {/* Strict Single-Language Print Toggle */}
            <div className="space-y-1.5">
              <label className="text-slate-500 dark:text-slate-400 flex items-center gap-1">
                <Globe size={12} className="text-emerald-600" />
                প্রিন্ট ও এক্সেল ভাষা (একক ভাষা)
              </label>
              <div className="grid grid-cols-2 gap-1 bg-slate-100 dark:bg-slate-950 p-1 rounded-xl border border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setPrintLang('bn')}
                  className={`py-1.5 rounded-lg font-black transition cursor-pointer ${
                    printLang === 'bn'
                      ? 'bg-[#0B5D3B] text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  বাংলা
                </button>
                <button
                  type="button"
                  onClick={() => setPrintLang('en')}
                  className={`py-1.5 rounded-lg font-black transition cursor-pointer ${
                    printLang === 'en'
                      ? 'bg-[#0B5D3B] text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  English
                </button>
              </div>
            </div>

            {/* Excel, Word & Print trigger buttons */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
              <button
                type="button"
                disabled={printableList.length === 0}
                onClick={async () => {
                  if (printableList.length === 0) return;
                  const XLSX = await import('xlsx');
                  const rows = buildAttendanceExcelRows({
                    records: printableList,
                    reportType: printReportType,
                    lang: printLang,
                  });
                  const ws = XLSX.utils.json_to_sheet(rows);
                  const wb = XLSX.utils.book_new();
                  XLSX.utils.book_append_sheet(wb, ws, 'Attendance');
                  XLSX.writeFile(wb, `Attendance_${printReportType}_${selectedDate}.xlsx`);
                }}
                className="w-full py-2.5 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 disabled:opacity-45 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 font-black text-xs rounded-xl flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                <Download size={14} /> Excel (.xlsx)
              </button>
              <button
                type="button"
                disabled={printableList.length === 0}
                onClick={async () => {
                  if (printableList.length === 0) return;
                  const { downloadWordDocument } = await import('@/lib/wordExportUtils');
                  const rows = buildAttendanceExcelRows({
                    records: printableList,
                    reportType: printReportType,
                    lang: printLang,
                  });
                  downloadWordDocument({
                    fileName: `Attendance_${printReportType}_${selectedDate}.doc`,
                    title: printLang === 'en' ? 'Student Attendance Report' : 'শিক্ষার্থীর হাজিরা রিপোর্ট',
                    metaPairs: [
                      { label: printLang === 'en' ? 'Report Date' : 'রিপোর্ট তারিখ', value: selectedDate },
                    ],
                    rows,
                    lang: printLang,
                  });
                }}
                className="w-full py-2.5 bg-blue-50 dark:bg-blue-950/50 hover:bg-blue-100 dark:hover:bg-blue-900/50 disabled:opacity-45 text-blue-800 dark:text-blue-300 border border-blue-200 dark:border-blue-800 font-black text-xs rounded-xl flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                <FileText size={14} /> Word (.doc)
              </button>
              <button
                type="button"
                onClick={() =>
                  triggerProfessionalPrint([
                    printLang === 'en' ? 'Attendance Report' : 'হাজিরা রিপোর্ট',
                    printReportType,
                    selectedDate,
                  ])
                }
                className="w-full py-2.5 bg-[#0B5D3B] hover:bg-[#094a2f] text-white font-black text-xs rounded-xl shadow-xs flex items-center justify-center gap-1.5 transition cursor-pointer active:scale-97"
              >
                <Printer size={14} /> প্রিন্ট / PDF
              </button>
            </div>
          </div>

          {/* Inline Report Preview sheet */}
          <div className="lg:col-span-2 space-y-4">
            {(() => {
              const pHeader = getAttendanceInstitutionHeader(schoolSettings, printLang);
              const pLabels = getAttendancePrintLabels(printReportType, printLang);
              const scopeText =
                isAdminRole && printScope === 'all'
                  ? pLabels.allClassesScope
                  : formatAttendanceClassAndBranch(selectedGrade, selectedBranch, printLang);
              const showReasonCol = printReportType === 'all' || printReportType === 'absent';

              return (
                <div className="bg-white print:bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-md text-slate-950 font-serif space-y-5 print:p-0 print:border-none print:shadow-none">
                  {/* Document Header (<div>, never <header>) */}
                  <div className="border-b-2 border-slate-950 pb-3 space-y-1.5">
                    <div className="flex items-center justify-center gap-3">
                      {schoolSettings.schoolLogo ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={schoolSettings.schoolLogo}
                          alt="School Logo"
                          className="w-12 h-12 object-contain shrink-0"
                        />
                      ) : (
                        <Building2 className="w-8 h-8 text-slate-900 shrink-0" />
                      )}
                      <div className="text-center">
                        <div className="text-xl sm:text-2xl font-black tracking-tight text-slate-950 font-serif leading-tight">
                          {pHeader.schoolName}
                        </div>
                        {(pHeader.address || pHeader.metaLine) && (
                          <p className="text-[11px] font-bold text-slate-800 font-sans mt-0.5">
                            {[pHeader.address, pHeader.metaLine].filter(Boolean).join(' • ')}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="text-center pt-1.5">
                      <span className="inline-block px-4 py-1 bg-slate-950 text-white font-black text-[11px] rounded tracking-wider font-sans">
                        {pLabels.reportTitle}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-slate-900 pt-2 px-1 font-sans">
                      <span>
                        {pLabels.scopeLabel}: <strong>{scopeText}</strong>
                      </span>
                      <span>
                        {pLabels.dateLabel}:{' '}
                        <strong className="font-mono">
                          {formatAttendanceDigits(selectedDate, printLang)}
                        </strong>
                      </span>
                      <span>
                        {pLabels.totalRecordsLabel}:{' '}
                        <strong className="font-mono">
                          {formatAttendanceDigits(printableList.length, printLang)}
                        </strong>
                      </span>
                    </div>
                  </div>

                  {/* Document Table */}
                  <div className="overflow-x-auto border border-slate-950 rounded-lg">
                    <table className="attendance-print-table w-full text-left text-xs border-collapse font-sans">
                      <thead>
                        <tr className="bg-slate-100 text-slate-950 font-black border-b border-slate-950 text-[11px]">
                          <th className="p-2 text-center border-r border-slate-950 w-9">
                            {pLabels.colSl}
                          </th>
                          <th className="p-2 border-r border-slate-950 w-28">
                            {pLabels.colClass}
                          </th>
                          <th className="p-2 text-center border-r border-slate-950 w-12">
                            {pLabels.colRoll}
                          </th>
                          <th className="p-2 border-r border-slate-950">{pLabels.colName}</th>
                          <th className="p-2 border-r border-slate-950">{pLabels.colGuardian}</th>
                          <th className="p-2 border-r border-slate-950 w-24 text-center">
                            {pLabels.colMobile}
                          </th>
                          <th className="p-2 text-center border-r border-slate-950 w-16">
                            {pLabels.colStatus}
                          </th>
                          {showReasonCol && <th className="p-2">{pLabels.colReason}</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-950 text-slate-950 font-medium">
                        {printableList.length === 0 ? (
                          <tr>
                            <td
                              colSpan={showReasonCol ? 8 : 7}
                              className="p-5 text-center text-slate-500 font-bold"
                            >
                              {pLabels.emptyText}
                            </td>
                          </tr>
                        ) : (
                          printableList.map((st, idx) => (
                            <tr key={st.id} className="border-b border-slate-950">
                              <td className="p-2 text-center font-mono font-bold border-r border-slate-950 text-[11px]">
                                {formatAttendanceDigits(idx + 1, printLang)}
                              </td>
                              <td className="p-2 font-bold border-r border-slate-950 text-[11px]">
                                {formatAttendanceClassAndBranch(st.grade, st.branch, printLang)}
                              </td>
                              <td className="p-2 text-center font-black font-mono border-r border-slate-950 text-[11px]">
                                {formatAttendanceDigits(st.roll, printLang)}
                              </td>
                              <td className="p-2 font-bold border-r border-slate-950">{st.name}</td>
                              <td className="p-2 border-r border-slate-950">{st.guardian}</td>
                              <td className="p-2 text-center font-mono font-bold border-r border-slate-950 text-[11px]">
                                {formatAttendanceDigits(st.mobile, printLang)}
                              </td>
                              <td className="p-2 text-center border-r border-slate-950 font-black text-[11px]">
                                <span
                                  className={
                                    st.status === 'Present'
                                      ? 'text-emerald-700'
                                      : st.status === 'Absent'
                                      ? 'text-rose-700'
                                      : 'text-amber-700'
                                  }
                                >
                                  {formatAttendanceStatusLabel(st.status, printLang)}
                                </span>
                              </td>
                              {showReasonCol && (
                                <td className="p-2 text-slate-700 text-[11px]">
                                  {st.reason || '—'}
                                </td>
                              )}
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* Atomic Signatures */}
                  <div className="attendance-signature-block pt-10 flex justify-between items-end text-center text-xs font-bold text-slate-950 font-sans">
                    <div className="space-y-1">
                      <div className="w-40 border-b border-slate-950 mx-auto" />
                      <p>{pHeader.preparedByTitle}</p>
                    </div>
                    <div className="space-y-1">
                      <div className="w-40 border-b border-slate-950 mx-auto" />
                      <p className="font-black">{pHeader.principalTitle}</p>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>

        </div>
      )}

      <style>{`
        @media print {
          @page {
            size: A4 portrait;
            margin: 10mm;
          }
          .attendance-print-table thead {
            display: table-header-group !important;
          }
          .attendance-print-table tr,
          .attendance-signature-block {
            page-break-inside: avoid !important;
            break-inside: avoid !important;
          }
        }
      `}</style>
    </div>
  );
}
