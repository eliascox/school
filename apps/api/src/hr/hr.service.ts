import { Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prisma.service';
import { CreateStaffDto, ProcessPayrollDto } from './dto/create-hr.dto';
import { Role } from '@prisma/client';

function stripPasswordHash<T extends { passwordHash?: unknown }>(
  user: T,
): Omit<T, 'passwordHash'> {
  const { passwordHash: _ignored, ...safeUser } = user;
  void _ignored;
  return safeUser;
}

@Injectable()
export class HrService {
  constructor(private readonly prisma: PrismaService) {}

  async createStaff(tenantId: string, dto: CreateStaffDto) {
    const ephemeralInitialPassword = randomBytes(18).toString('base64url');
    const passwordHash = await bcrypt.hash(ephemeralInitialPassword, 10);

    const user = await this.prisma.user.create({
      data: {
        name: dto.name,
        email: dto.email,
        passwordHash,
        role: Role.TEACHER,
        tenantId,
      },
    });

    const teacherProfile = await this.prisma.teacherProfile.create({
      data: {
        userId: user.id,
        employeeId: dto.employeeId,
        qualification: dto.qualification,
      },
    });

    return {
      user: stripPasswordHash(user),
      teacherProfile,
      basicSalary: dto.basicSalary,
    };
  }

  async findAllStaff(tenantId: string) {
    const users = await this.prisma.user.findMany({
      where: {
        tenantId,
        role: { in: [Role.TEACHER, Role.HR, Role.ACCOUNTANT] },
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        tenantId: true,
        createdAt: true,
        updatedAt: true,
        teacherProfile: true,
      },
    });
    return users.map((u) =>
      stripPasswordHash(u as { passwordHash?: unknown } & typeof u),
    );
  }

  async processPayroll(tenantId: string, dto: ProcessPayrollDto) {
    const teacher = await this.prisma.teacherProfile.findUnique({
      where: { employeeId: dto.employeeId },
      include: { user: true },
    });

    if (!teacher || teacher.user.tenantId !== tenantId) {
      throw new NotFoundException('Staff member not found');
    }

    const bonus = dto.bonus || 0;
    const deductions = dto.deductions || 0;
    const baseSalary = 25000;
    const netSalary = baseSalary + bonus - deductions;

    return {
      payrollId: `PAY-${Date.now()}`,
      employeeId: dto.employeeId,
      employeeName: teacher.user.name,
      month: dto.month,
      year: dto.year,
      baseSalary,
      bonus,
      deductions,
      netSalary,
      status: 'PAID',
      processedAt: new Date(),
    };
  }
}
