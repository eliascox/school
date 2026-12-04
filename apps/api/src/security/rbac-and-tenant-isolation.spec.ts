import 'reflect-metadata';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Role, SchoolStatus } from '@prisma/client';
import { BackupController } from '../backup/backup.controller';
import { BackupService } from '../backup/backup.service';
import { SyncController } from '../sync/sync.controller';
import { SyncService } from '../sync/sync.service';
import { FinanceController } from '../finance/finance.controller';
import { CommunicationController } from '../communication/communication.controller';
import { AcademicController } from '../academic/academic.controller';
import { AcademicService } from '../academic/academic.service';
import { SchoolsService } from '../schools/schools.service';
import { RolesGuard } from '../auth/roles.guard';
import { ROLES_KEY } from '../auth/roles.decorator';

function getMethodRoles(proto: object, methodName: string): Role[] | undefined {
  const fn = Object.getOwnPropertyDescriptor(proto, methodName)
    ?.value as object;
  return Reflect.getMetadata(ROLES_KEY, fn) as Role[] | undefined;
}

describe('API RBAC, Cross-Tenant Isolation & Secret Redaction', () => {
  it('applies RolesGuard and @Roles across protected controllers', () => {
    for (const Ctrl of [
      BackupController,
      SyncController,
      FinanceController,
      CommunicationController,
      AcademicController,
    ]) {
      const guards = (Reflect.getMetadata(GUARDS_METADATA, Ctrl) ??
        []) as unknown[];
      expect(guards).toContain(RolesGuard);
    }

    expect(
      getMethodRoles(FinanceController.prototype, 'getFinancialReport'),
    ).toEqual([Role.SUPER_ADMIN, Role.ADMIN, Role.ACCOUNTANT]);

    expect(
      getMethodRoles(CommunicationController.prototype, 'createNotice'),
    ).toEqual([Role.SUPER_ADMIN, Role.ADMIN, Role.TEACHER]);

    expect(
      getMethodRoles(CommunicationController.prototype, 'getNotices'),
    ).toContain(Role.STUDENT);
  });

  it('blocks cross-tenant access on BackupController when schoolCode belongs to another tenant', async () => {
    const prismaMock = {
      tenant: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'tenant-A',
          schoolCode: 'SCH-AAA',
        }),
      },
    };
    const backupServiceMock = {
      registerBackup: jest.fn(),
      listBackups: jest.fn(),
      getBackup: jest.fn(),
    };
    const controller = new BackupController(
      backupServiceMock as unknown as BackupService,
      prismaMock as never,
    );

    const userFromTenantA = {
      userId: 'u-1',
      email: 'admin@a.edu',
      role: Role.ADMIN,
      tenantId: 'tenant-A',
    };

    await expect(
      controller.listBackups('SCH-BBB', undefined, { user: userFromTenantA }),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      controller.registerBackup(
        {
          schoolCode: 'SCH-BBB',
          fileName: 'bkp',
          sizeBytes: 100,
          sha256: 'abc',
          recordCounts: {},
        },
        undefined,
        { user: userFromTenantA },
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('blocks cross-tenant access on SyncService pushBatch and pullChanges', async () => {
    const prismaMock = {
      tenant: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'tenant-B',
          schoolCode: 'SCH-BBB',
        }),
      },
    };
    const syncService = new SyncService(prismaMock as never);
    const controller = new SyncController(syncService);

    const userFromTenantA = {
      userId: 'u-1',
      email: 'admin@a.edu',
      role: Role.ADMIN,
      tenantId: 'tenant-A',
    };

    await expect(
      controller.pushBatch(
        {
          schoolId: 'tenant-B',
          deviceFingerprint: 'dev-1',
          batchId: 'b-1',
          items: [],
        },
        { user: userFromTenantA },
      ),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      controller.pullChanges(
        {
          schoolId: 'tenant-B',
          deviceFingerprint: 'dev-1',
        },
        { user: userFromTenantA },
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('blocks cross-tenant IDOR in AcademicService.createSection and findSectionsByClass', async () => {
    const prismaMock = {
      class: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
      section: {
        create: jest.fn(),
        findMany: jest.fn(),
      },
    };
    const academicService = new AcademicService(prismaMock as never);

    await expect(
      academicService.createSection('tenant-A', {
        name: 'A',
        classId: 'class-of-tenant-B',
      }),
    ).rejects.toThrow(NotFoundException);

    await expect(
      academicService.findSectionsByClass('tenant-A', 'class-of-tenant-B'),
    ).rejects.toThrow(NotFoundException);
    expect(prismaMock.section.create).not.toHaveBeenCalled();
  });

  it('redacts licenseKey and signedToken in SchoolsService.getSchoolStatus unless active bound deviceFingerprint matches', async () => {
    const prismaMock = {
      tenant: {
        findUnique: jest.fn().mockResolvedValue({
          id: 't-1',
          schoolCode: 'SCH-104920',
          name: 'Baraitali High School',
          status: SchoolStatus.APPROVED,
          rejectionReason: null,
          suspensionReason: null,
          licenses: [
            {
              licenseKey: 'SCH-SECRET-KEY-9999',
              signedPayload: JSON.stringify({ signature: 'RSA-SIG-123' }),
              validUntil: new Date('2027-01-01'),
            },
          ],
          devices: [{ fingerprintHash: 'trusted-hw-fp-1', isActive: true }],
        }),
      },
    };
    const schoolsService = new SchoolsService(prismaMock as never, {} as never);

    const anonymousStatus = await schoolsService.getSchoolStatus('SCH-104920');
    expect(anonymousStatus.licenseKey).toBeUndefined();
    expect(anonymousStatus.signedToken).toBeNull();

    const boundDeviceStatus = await schoolsService.getSchoolStatus(
      'SCH-104920',
      'trusted-hw-fp-1',
    );
    expect(boundDeviceStatus.licenseKey).toBe('SCH-SECRET-KEY-9999');
    expect(boundDeviceStatus.signedToken).toEqual({ signature: 'RSA-SIG-123' });
  });
});
