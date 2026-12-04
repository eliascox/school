import 'reflect-metadata';
import { Test, TestingModule } from '@nestjs/testing';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Role } from '@prisma/client';
import { HrService } from './hr.service';
import { HrController } from './hr.controller';
import { PrismaService } from '../prisma/prisma.service';
import { RolesGuard } from '../auth/roles.guard';
import { ROLES_KEY } from '../auth/roles.decorator';

describe('HrService & HrController Security', () => {
  let service: HrService;
  let prismaMock: {
    user: { create: jest.Mock; findMany: jest.Mock };
    teacherProfile: { create: jest.Mock; findUnique: jest.Mock };
  };

  beforeEach(async () => {
    prismaMock = {
      user: {
        create: jest
          .fn()
          .mockImplementation(({ data }: { data: Record<string, unknown> }) =>
            Promise.resolve({
              id: 'u-staff-1',
              ...data,
              createdAt: new Date(),
            }),
          ),
        findMany: jest.fn().mockResolvedValue([
          {
            id: 'u-staff-1',
            name: 'Kamal Uddin',
            email: 'kamal@school.edu',
            passwordHash: '$2b$10$secretHashValueShouldNeverLeak',
            role: Role.TEACHER,
            tenantId: 'tenant-1',
            teacherProfile: { id: 'tp-1', employeeId: 'EMP-01' },
          },
        ]),
      },
      teacherProfile: {
        create: jest.fn().mockResolvedValue({
          id: 'tp-1',
          userId: 'u-staff-1',
          employeeId: 'EMP-01',
          qualification: 'M.Sc',
        }),
        findUnique: jest.fn(),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [HrService, { provide: PrismaService, useValue: prismaMock }],
    }).compile();

    service = module.get<HrService>(HrService);
  });

  it('hashes a random password with bcrypt and strips passwordHash in createStaff', async () => {
    const res = await service.createStaff('tenant-1', {
      name: 'Kamal Uddin',
      email: 'kamal@school.edu',
      employeeId: 'EMP-01',
      qualification: 'M.Sc',
      basicSalary: 30000,
    });

    const firstCall = prismaMock.user.create.mock.calls[0] as [
      { data: { passwordHash?: string } },
    ];
    const createCallArg = firstCall[0].data;
    expect(createCallArg.passwordHash).toBeDefined();
    expect(createCallArg.passwordHash).not.toBe('defaultPasswordHash123');
    expect(String(createCallArg.passwordHash)).toMatch(/^\$2[aby]\$/);
    expect((res.user as Record<string, unknown>).passwordHash).toBeUndefined();
  });

  it('strips passwordHash from findAllStaff results', async () => {
    const list = await service.findAllStaff('tenant-1');
    expect(list).toHaveLength(1);
    expect(
      (list[0] as unknown as Record<string, unknown>).passwordHash,
    ).toBeUndefined();
  });

  it('protects HrController with RolesGuard and explicit @Roles metadata', () => {
    const guards = (Reflect.getMetadata(GUARDS_METADATA, HrController) ??
      []) as unknown[];
    expect(guards).toContain(RolesGuard);
    const handler = Object.getOwnPropertyDescriptor(
      HrController.prototype,
      'createStaff',
    )?.value as object;
    const createRoles = Reflect.getMetadata(ROLES_KEY, handler) as Role[];
    expect(createRoles).toEqual([Role.SUPER_ADMIN, Role.ADMIN, Role.HR]);
  });
});
