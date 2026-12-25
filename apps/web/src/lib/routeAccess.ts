/**
 * Central route-access rules for the /dashboard & /super-admin areas.
 *
 * Supports 4 institutional roles:
 *  - `super_admin`: Full ownership including User & Role Management (`/dashboard/users`) & `/super-admin`
 *  - `admin`: Full academic, student, exam, finance & school management (restricted from Super Admin console)
 *  - `accounts`: Scoped financial portal (Finance, Ledger, Stipend, Student Lookup, Notices)
 *  - `teacher`: Scoped teacher portal (Home, Attendance, Mark Entry, OMR, Routine, Seat Plan, Leaves, Notices)
 */

export type SessionRole = 'super_admin' | 'admin' | 'accounts' | 'teacher';

export const ADMIN_HOME = '/dashboard';
export const ACCOUNTS_HOME = '/dashboard/finance';
export const TEACHER_HOME = '/dashboard/teacher-portal';
export const LOGIN_ROUTE = '/login';

/** Routes strictly restricted to Super Admin (`super_admin`). */
export const SUPER_ADMIN_ONLY_PREFIXES: readonly string[] = [
  '/super-admin',
  '/dashboard/users',
];

/** Dashboard routes an Accounts officer (`accounts`) may open. */
export const ACCOUNTS_ALLOWED_PREFIXES: readonly string[] = [
  '/dashboard/finance',
  '/dashboard/ledger',
  '/dashboard/stipend',
  '/dashboard/students',
  '/dashboard/notices',
];

/** Dashboard routes a teacher (`teacher`) may open. Matching is by path prefix. */
export const TEACHER_ALLOWED_PREFIXES: readonly string[] = [
  '/dashboard/teacher-portal',
  '/dashboard/exam/mark-entry',
  '/dashboard/exam/omr',
  '/dashboard/exam/seat-plan',
  '/dashboard/exam/attendance-sheets',
  '/dashboard/academic/attendance',
  '/dashboard/routine',
  '/dashboard/notices',
];

export const ROLE_LABELS_BN: Record<SessionRole, string> = {
  super_admin: 'সুপার অ্যাডমিন',
  admin: 'অ্যাডমিন',
  accounts: 'একাউন্স / হিসাবরক্ষক',
  teacher: 'সহকারী শিক্ষক',
};

export const ROLE_LABELS_EN: Record<SessionRole, string> = {
  super_admin: 'Super Admin',
  admin: 'Administrator',
  accounts: 'Accounts Officer',
  teacher: 'Teacher',
};

export function isValidSessionRole(role: unknown): role is SessionRole {
  return (
    role === 'super_admin' ||
    role === 'admin' ||
    role === 'accounts' ||
    role === 'teacher'
  );
}

export function isSuperAdminRole(role: string | null | undefined): boolean {
  return role === 'super_admin';
}

export function isAdminLikeRole(role: string | null | undefined): boolean {
  return role === 'super_admin' || role === 'admin';
}

export function getRoleHomeRoute(role: string | null | undefined): string {
  if (role === 'super_admin' || role === 'admin') return ADMIN_HOME;
  if (role === 'accounts') return ACCOUNTS_HOME;
  if (role === 'teacher') return TEACHER_HOME;
  return LOGIN_ROUTE;
}

/** Strip query/hash and the trailing slash added by `trailingSlash: true`. */
export function normalizePath(pathname: string | null | undefined): string {
  if (!pathname) return '/';
  let p = pathname.split('?')[0].split('#')[0];
  if (p.length > 1 && p.endsWith('/')) p = p.slice(0, -1);
  return p || '/';
}

function matchesPrefix(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(prefix + '/');
}

export function canAccessDashboardRoute(
  role: SessionRole | null | undefined,
  pathname: string,
): boolean {
  const path = normalizePath(pathname);
  if (role === 'super_admin') return true;
  if (role === 'admin') {
    return !SUPER_ADMIN_ONLY_PREFIXES.some((pre) => matchesPrefix(path, pre));
  }
  if (role === 'accounts') {
    return ACCOUNTS_ALLOWED_PREFIXES.some((pre) => matchesPrefix(path, pre));
  }
  if (role === 'teacher') {
    return TEACHER_ALLOWED_PREFIXES.some((pre) => matchesPrefix(path, pre));
  }
  return false;
}

/**
 * Returns where the user should be sent, or `null` if the current route is allowed.
 */
export function getDashboardRedirect(
  session: { role?: string } | null | undefined,
  pathname: string,
): string | null {
  const role = session?.role;
  if (!isValidSessionRole(role)) return LOGIN_ROUTE;
  if (canAccessDashboardRoute(role, pathname)) return null;
  return getRoleHomeRoute(role);
}
