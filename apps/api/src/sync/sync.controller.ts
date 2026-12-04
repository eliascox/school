import {
  Controller,
  Post,
  Body,
  HttpCode,
  HttpStatus,
  UseGuards,
  Request,
} from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Role } from '@prisma/client';
import { SyncService } from './sync.service';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import type { AuthenticatedRequest } from '../auth/authenticated-request.interface';
import type {
  SyncPushBatchRequest,
  SyncPushBatchResponse,
  SyncPullRequest,
  SyncPullResponse,
} from '@sms/shared-types';

@ApiTags('Offline Two-Way Sync')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.TEACHER, Role.HR, Role.ACCOUNTANT)
@Controller('api/v1/sync')
export class SyncController {
  constructor(private readonly syncService: SyncService) {}

  @Post('push')
  @HttpCode(HttpStatus.OK)
  async pushBatch(
    @Body() dto: SyncPushBatchRequest,
    @Request() req?: AuthenticatedRequest,
  ): Promise<SyncPushBatchResponse> {
    return this.syncService.pushBatch(dto, req?.user);
  }

  @Post('pull')
  @HttpCode(HttpStatus.OK)
  async pullChanges(
    @Body() dto: SyncPullRequest,
    @Request() req?: AuthenticatedRequest,
  ): Promise<SyncPullResponse> {
    return this.syncService.pullChanges(dto, req?.user);
  }
}
