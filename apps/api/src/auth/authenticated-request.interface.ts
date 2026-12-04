import { Role } from '@prisma/client';

export interface AuthenticatedUser {
  userId: string;
  email?: string;
  role: Role | string;
  tenantId: string;
}

export interface AuthenticatedRequest {
  user: AuthenticatedUser;
}
