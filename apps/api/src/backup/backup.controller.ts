import {
  Controller,
  Post,
  Get,
  Body,
  Query,
  Param,
  Headers,
  Request,
  UseGuards,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { Role } from '@prisma/client';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { BackupService, CloudBackupItem } from './backup.service';
import { PrismaService } from '../prisma/prisma.service';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import type {
  AuthenticatedRequest,
  AuthenticatedUser,
} from '../auth/authenticated-request.interface';

export class RegisterBackupDto {
  schoolCode!: string;
  fileName!: string;
  sizeBytes!: number;
  sha256!: string;
  recordCounts!: Record<string, unknown>;
}

@ApiTags('Disaster Recovery Backups')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Controller('api/v1/backups')
export class BackupController {
  constructor(
    private readonly backupService: BackupService,
    private readonly prisma: PrismaService,
  ) {}

  private async assertSchoolAccess(
    user: AuthenticatedUser | undefined,
    requestedSchoolCode: string,
  ): Promise<void> {
    if (!user) {
      throw new ForbiddenException('Authentication required');
    }
    if (user.role === Role.SUPER_ADMIN) {
      return;
    }
    if (!user.tenantId) {
      throw new ForbiddenException('Missing tenant identity');
    }
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: user.tenantId },
      select: { id: true, schoolCode: true },
    });
    if (
      !tenant ||
      tenant.schoolCode.toUpperCase() !==
        requestedSchoolCode.trim().toUpperCase()
    ) {
      throw new ForbiddenException('Cross-tenant backup access denied');
    }
  }

  @Post('register')
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  @ApiOperation({ summary: 'Register encrypted backup in Central Cloud Vault' })
  async registerBackup(
    @Body() dto: RegisterBackupDto,
    @Headers('x-device-fingerprint') deviceFingerprint?: string,
    @Request() req?: AuthenticatedRequest,
  ): Promise<CloudBackupItem> {
    if (!dto.schoolCode || !dto.fileName) {
      throw new BadRequestException('স্কুল কোড এবং ফাইলের নাম আবশ্যক।');
    }
    await this.assertSchoolAccess(req?.user, dto.schoolCode);
    return this.backupService.registerBackup(dto.schoolCode, {
      fileName: dto.fileName,
      sizeBytes: dto.sizeBytes,
      sha256: dto.sha256,
      recordCounts: dto.recordCounts,
      deviceFingerprint,
    });
  }

  @Get('list')
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.ACCOUNTANT)
  @ApiOperation({ summary: 'List cloud disaster recovery backups for school' })
  async listBackups(
    @Query('schoolCode') schoolCode?: string,
    @Headers('x-school-code') headerSchoolCode?: string,
    @Request() req?: AuthenticatedRequest,
  ): Promise<CloudBackupItem[]> {
    const code = schoolCode || headerSchoolCode;
    if (!code) {
      throw new BadRequestException('স্কুল কোড উল্লেখ করা আবশ্যক।');
    }
    await this.assertSchoolAccess(req?.user, code);
    return this.backupService.listBackups(code);
  }

  @Get(':id')
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.ACCOUNTANT)
  @ApiOperation({ summary: 'Get backup detail from Central Cloud Vault' })
  async getBackup(
    @Param('id') id: string,
    @Query('schoolCode') schoolCode?: string,
    @Headers('x-school-code') headerSchoolCode?: string,
    @Request() req?: AuthenticatedRequest,
  ): Promise<CloudBackupItem> {
    const code = schoolCode || headerSchoolCode;
    if (!code) {
      throw new BadRequestException('স্কুল কোড উল্লেখ করা আবশ্যক।');
    }
    await this.assertSchoolAccess(req?.user, code);
    return this.backupService.getBackup(code, id);
  }
}
