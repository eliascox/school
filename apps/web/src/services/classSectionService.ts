import type { Student } from './studentService';
import {
  AcademicShift,
  CLASSES_STORAGE_KEY,
  ClassItem as NormalizedClassItem,
  DEFAULT_CLASSES as CANONICAL_DEFAULT_CLASSES,
  SectionBranch as NormalizedSectionBranch,
  countSectionStudents,
  normalizeAndMigrateClasses,
} from '@/lib/classesSectionUtils';

export type SectionBranch = NormalizedSectionBranch;
export type ClassItem = NormalizedClassItem;

const STORAGE_KEY = CLASSES_STORAGE_KEY;

export const DEFAULT_CLASSES: ClassItem[] = CANONICAL_DEFAULT_CLASSES;

type StudentSectionRef = Pick<Student, 'grade' | 'gradeBn' | 'section' | 'branch' | 'group'>;

function readRawStudentsForMigration(): StudentSectionRef[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem('sms_students');
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StudentSectionRef[]) : [];
  } catch {
    return [];
  }
}

class ClassSectionService {
  private listeners: Array<(classes: ClassItem[]) => void> = [];
  private isSavingInternal = false;

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', (e) => {
        if (!e.key || e.key === STORAGE_KEY) {
          this.notifyListeners();
        }
      });
      window.addEventListener('sms_academic_classes_changed', () => {
        if (!this.isSavingInternal) {
          this.notifyListeners();
        }
      });
      window.addEventListener('sms_workspace_synced', () => {
        this.notifyListeners();
      });
    }
  }

  public getClasses(): ClassItem[] {
    if (typeof window === 'undefined') return DEFAULT_CLASSES;
    try {
      const data = localStorage.getItem(STORAGE_KEY);
      if (!data) {
        return DEFAULT_CLASSES;
      }
      const parsed = JSON.parse(data);
      if (!Array.isArray(parsed) || parsed.length === 0) {
        return DEFAULT_CLASSES;
      }
      const liveStudents = readRawStudentsForMigration();
      const { classes } = normalizeAndMigrateClasses(parsed, {
        getLiveStudentCount: (gradeNum, secName) =>
          countSectionStudents(liveStudents, gradeNum, secName),
      });
      return classes.length > 0 ? classes : DEFAULT_CLASSES;
    } catch (err) {
      console.error('Failed to load academic classes', err);
      return DEFAULT_CLASSES;
    }
  }

  public getClassByGrade(grade: string | number): ClassItem | undefined {
    const classes = this.getClasses();
    const gradeNum =
      typeof grade === 'number' ? grade : parseInt(String(grade).replace(/\D/g, ''), 10);
    return classes.find((c) => c.gradeNumber === gradeNum || c.id === `cls-${gradeNum}`);
  }

  public getSectionsForGrade(grade: string | number): SectionBranch[] {
    const foundClass = this.getClassByGrade(grade);
    return foundClass?.sections || [];
  }

  public addSection(
    classId: string,
    sectionData: {
      name: string;
      room?: string;
      capacity?: number;
      sectionTeacher?: string;
      shift?: AcademicShift | 'Morning' | 'Day';
    },
  ): SectionBranch {
    const classes = this.getClasses();
    let created: SectionBranch | null = null;

    const normalizedShift: AcademicShift =
      sectionData.shift === 'প্রভাতি (Morning)' || sectionData.shift === 'Morning'
        ? 'প্রভাতি (Morning)'
        : 'দিবা (Day)';

    const updated = classes.map((c) => {
      if (c.id === classId || c.gradeNumber === Number(classId.replace(/\D/g, ''))) {
        created = {
          id: `sec-${c.gradeNumber}-${Date.now()}`,
          name: sectionData.name.trim(),
          room: sectionData.room?.trim() || 'রুম ১০১',
          capacity: Number(sectionData.capacity) || 50,
          studentCount: 0,
          sectionTeacher: sectionData.sectionTeacher?.trim() || '',
          shift: normalizedShift,
          isCustom: true,
        };
        return {
          ...c,
          sections: [...c.sections, created],
        };
      }
      return c;
    });

    if (created) {
      this.saveClasses(updated);
      return created;
    }
    throw new Error('Class not found');
  }

  public updateSection(
    classId: string,
    sectionId: string,
    updates: Partial<SectionBranch>,
  ): boolean {
    const classes = this.getClasses();
    let updatedAny = false;

    const updated = classes.map((c) => {
      if (c.id === classId || c.sections.some((s) => s.id === sectionId)) {
        const nextSections = c.sections.map((s) => {
          if (s.id === sectionId) {
            updatedAny = true;
            return { ...s, ...updates };
          }
          return s;
        });
        return { ...c, sections: nextSections };
      }
      return c;
    });

    if (updatedAny) {
      this.saveClasses(updated);
      return true;
    }
    return false;
  }

  public deleteSection(classId: string, sectionId: string): boolean {
    const classes = this.getClasses();
    let deleted = false;

    const updated = classes.map((c) => {
      if (c.id === classId || c.sections.some((s) => s.id === sectionId)) {
        const nextSections = c.sections.filter((s) => s.id !== sectionId);
        if (nextSections.length !== c.sections.length) {
          deleted = true;
        }
        return { ...c, sections: nextSections };
      }
      return c;
    });

    if (deleted) {
      this.saveClasses(updated);
      return true;
    }
    return false;
  }

  public updateClass(classId: string, updates: Partial<ClassItem>): boolean {
    const classes = this.getClasses();
    let updatedAny = false;

    const updated = classes.map((c) => {
      if (c.id === classId) {
        updatedAny = true;
        return { ...c, ...updates };
      }
      return c;
    });

    if (updatedAny) {
      this.saveClasses(updated);
      return true;
    }
    return false;
  }

  public subscribe(listener: (classes: ClassItem[]) => void): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }

  private saveClasses(classes: ClassItem[]): void {
    if (typeof window === 'undefined') return;
    try {
      this.isSavingInternal = true;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(classes));
      this.notifyListeners();
      window.dispatchEvent(new CustomEvent('sms_academic_classes_changed', { detail: classes }));
      if (process.env.NODE_ENV !== 'test') {
        import('./firebaseSyncService')
          .then(({ firebaseSyncService }) => {
            classes.forEach((cls) => {
              firebaseSyncService.syncClassToCloud(cls).catch(() => {});
            });
          })
          .catch(() => {});
      }
    } catch (err) {
      console.error('Failed to save academic classes', err);
    } finally {
      this.isSavingInternal = false;
    }
  }

  private notifyListeners(): void {
    const classes = this.getClasses();
    this.listeners.forEach((l) => l(classes));
  }
}

export const classSectionService = new ClassSectionService();
