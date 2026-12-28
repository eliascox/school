'use client';

import type { SeatPlanEntry } from '@/services/examSeatPlanService';
import {
  type ExamHallRollStatus,
  type ExamHallRoomRollCall,
  buildExamHallRollCallStorageKey,
} from '@/lib/seatPlanRollCallUtils';

function dispatchStorageSafe() {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    try {
      window.dispatchEvent(new Event('storage'));
    } catch {
      // Ignore non-browser test mock environments
    }
  }
}

function triggerCloudSync(storageKey: string): void {
  if (typeof window === 'undefined' || process.env.NODE_ENV === 'test') return;
  import('./firebaseSyncService')
    .then(({ firebaseSyncService }) =>
      firebaseSyncService.syncAttendanceKeysToCloud([storageKey]).catch(() => false)
    )
    .catch(() => {});
}

export const examHallRollCallService = {
  getRollCall(
    examId: string,
    date: string,
    shift: 'Morning' | 'Afternoon',
    roomId: string
  ): ExamHallRoomRollCall | null {
    if (typeof window === 'undefined' || !examId || !date || !roomId) return null;
    const key = buildExamHallRollCallStorageKey(examId, date, shift, roomId);
    try {
      const raw = localStorage.getItem(key);
      if (!raw || !raw.trim().startsWith('{')) return null;
      const parsed = JSON.parse(raw) as ExamHallRoomRollCall;
      if (!parsed || typeof parsed !== 'object' || !parsed.entries) return null;
      return parsed;
    } catch {
      return null;
    }
  },

  saveRollCall(record: ExamHallRoomRollCall): ExamHallRoomRollCall {
    const key = buildExamHallRollCallStorageKey(
      record.examId,
      record.date,
      record.shift,
      record.roomId
    );
    const next: ExamHallRoomRollCall = {
      ...record,
      id: key,
      updatedAt: new Date().toISOString(),
    };
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(key, JSON.stringify(next));
        dispatchStorageSafe();
        triggerCloudSync(key);
      } catch {
        // Ignore quota errors
      }
    }
    return next;
  },

  markAllRoomPresent(params: {
    examId: string;
    examTitle: string;
    date: string;
    shift: 'Morning' | 'Afternoon';
    roomId: string;
    roomNo: string;
    roomName: string;
    roomEntries: SeatPlanEntry[];
    subjectName?: string;
    invigilatorName?: string;
  }): ExamHallRoomRollCall {
    const existing = this.getRollCall(params.examId, params.date, params.shift, params.roomId);
    const now = new Date().toISOString();
    const entries = { ...(existing?.entries || {}) };
    for (const seat of params.roomEntries) {
      entries[seat.studentId] = {
        ...(entries[seat.studentId] || {}),
        studentId: seat.studentId,
        roll: seat.roll,
        studentName: seat.studentName,
        grade: seat.grade,
        status: 'present',
        updatedAt: now,
      };
    }
    return this.saveRollCall({
      id: buildExamHallRollCallStorageKey(params.examId, params.date, params.shift, params.roomId),
      examId: params.examId,
      examTitle: params.examTitle,
      date: params.date,
      shift: params.shift,
      roomId: params.roomId,
      roomNo: params.roomNo,
      roomName: params.roomName,
      subjectName: params.subjectName ?? existing?.subjectName,
      invigilatorName: params.invigilatorName ?? existing?.invigilatorName,
      entries,
      updatedAt: now,
    });
  },

  setStudentRollEntry(params: {
    examId: string;
    examTitle: string;
    date: string;
    shift: 'Morning' | 'Afternoon';
    roomId: string;
    roomNo: string;
    roomName: string;
    seat: SeatPlanEntry;
    status?: ExamHallRollStatus;
    scriptSerial?: string;
    remark?: string;
    subjectName?: string;
    invigilatorName?: string;
  }): ExamHallRoomRollCall {
    const existing = this.getRollCall(params.examId, params.date, params.shift, params.roomId);
    const now = new Date().toISOString();
    const prevEntry = existing?.entries?.[params.seat.studentId];
    const nextEntry = {
      studentId: params.seat.studentId,
      roll: params.seat.roll,
      studentName: params.seat.studentName,
      grade: params.seat.grade,
      status: params.status ?? prevEntry?.status ?? 'present',
      scriptSerial:
        params.scriptSerial !== undefined ? params.scriptSerial : prevEntry?.scriptSerial,
      remark: params.remark !== undefined ? params.remark : prevEntry?.remark,
      updatedAt: now,
    };

    return this.saveRollCall({
      id: buildExamHallRollCallStorageKey(params.examId, params.date, params.shift, params.roomId),
      examId: params.examId,
      examTitle: params.examTitle,
      date: params.date,
      shift: params.shift,
      roomId: params.roomId,
      roomNo: params.roomNo,
      roomName: params.roomName,
      subjectName: params.subjectName ?? existing?.subjectName,
      invigilatorName: params.invigilatorName ?? existing?.invigilatorName,
      entries: {
        ...(existing?.entries || {}),
        [params.seat.studentId]: nextEntry,
      },
      updatedAt: now,
    });
  },

  updateRoomMeta(params: {
    examId: string;
    examTitle: string;
    date: string;
    shift: 'Morning' | 'Afternoon';
    roomId: string;
    roomNo: string;
    roomName: string;
    subjectName?: string;
    invigilatorName?: string;
  }): ExamHallRoomRollCall {
    const existing = this.getRollCall(params.examId, params.date, params.shift, params.roomId);
    return this.saveRollCall({
      id: buildExamHallRollCallStorageKey(params.examId, params.date, params.shift, params.roomId),
      examId: params.examId,
      examTitle: params.examTitle,
      date: params.date,
      shift: params.shift,
      roomId: params.roomId,
      roomNo: params.roomNo,
      roomName: params.roomName,
      subjectName: params.subjectName,
      invigilatorName: params.invigilatorName,
      entries: existing?.entries || {},
      updatedAt: new Date().toISOString(),
    });
  },

  clearRoomRollCall(
    examId: string,
    date: string,
    shift: 'Morning' | 'Afternoon',
    roomId: string
  ): void {
    if (typeof window === 'undefined') return;
    const key = buildExamHallRollCallStorageKey(examId, date, shift, roomId);
    try {
      localStorage.removeItem(key);
      dispatchStorageSafe();
    } catch {
      // Ignore
    }
  },
};
