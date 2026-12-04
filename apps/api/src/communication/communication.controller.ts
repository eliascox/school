import {
  Controller,
  Get,
  Post,
  Body,
  UseGuards,
  Request,
} from '@nestjs/common';
import { CommunicationService } from './communication.service';
import {
  CreateNoticeDto,
  SendSmsDto,
  SendPushNotificationDto,
} from './dto/create-communication.dto';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { AuthGuard } from '@nestjs/passport';
import { Role } from '@prisma/client';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import type { AuthenticatedRequest } from '../auth/authenticated-request.interface';

@ApiTags('Communication')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Controller('communication')
export class CommunicationController {
  constructor(private readonly communicationService: CommunicationService) {}

  @Post('notices')
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.TEACHER)
  @ApiOperation({ summary: 'Create a new notice on the Notice Board' })
  createNotice(
    @Request() req: AuthenticatedRequest,
    @Body() dto: CreateNoticeDto,
  ) {
    return this.communicationService.createNotice(req.user.tenantId, dto);
  }

  @Get('notices')
  @Roles(
    Role.SUPER_ADMIN,
    Role.ADMIN,
    Role.TEACHER,
    Role.STUDENT,
    Role.PARENT,
    Role.HR,
    Role.ACCOUNTANT,
  )
  @ApiOperation({ summary: 'Get all active notices for current school' })
  getNotices(@Request() req: AuthenticatedRequest) {
    return this.communicationService.getNotices(req.user.tenantId);
  }

  @Post('sms/send')
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.TEACHER)
  @ApiOperation({ summary: 'Send SMS via SMS Gateway' })
  sendSms(@Request() req: AuthenticatedRequest, @Body() dto: SendSmsDto) {
    return this.communicationService.sendBulkSms(req.user.tenantId, dto);
  }

  @Post('push-notifications/send')
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.TEACHER)
  @ApiOperation({ summary: 'Send Push Notification to mobile devices' })
  sendPushNotification(
    @Request() req: AuthenticatedRequest,
    @Body() dto: SendPushNotificationDto,
  ) {
    return this.communicationService.sendPushNotification(
      req.user.tenantId,
      dto,
    );
  }
}
