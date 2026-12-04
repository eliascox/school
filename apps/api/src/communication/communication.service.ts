import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateNoticeDto,
  SendSmsDto,
  SendPushNotificationDto,
} from './dto/create-communication.dto';

@Injectable()
export class CommunicationService {
  constructor(private readonly prisma: PrismaService) {}

  // --- NOTICE BOARD ---
  createNotice(tenantId: string, dto: CreateNoticeDto) {
    return Promise.resolve({
      id: `NOTICE-${Date.now()}`,
      tenantId,
      title: dto.title,
      content: dto.content,
      targetAudience: dto.targetAudience,
      publishedAt: new Date(),
    });
  }

  getNotices(tenantId: string) {
    return Promise.resolve([
      {
        id: 'NOTICE-101',
        tenantId,
        title: 'Upcoming Midterm Examination',
        content: 'Midterm exams start from 15th August. Prepare schedule.',
        targetAudience: 'ALL',
        publishedAt: new Date(),
      },
    ]);
  }

  // --- SMS GATEWAY (e.g., Greenweb / Twilio / Teletalk) ---
  sendBulkSms(tenantId: string, dto: SendSmsDto) {
    void tenantId;
    console.log(
      `[SMS Gateway] Sending SMS to ${dto.phoneNumbers.length} recipient(s): "${dto.message}"`,
    );
    return Promise.resolve({
      success: true,
      deliveredCount: dto.phoneNumbers.length,
      smsBatchId: `SMS-${Date.now()}`,
      message: dto.message,
    });
  }

  // --- PUSH NOTIFICATION (FCM / Expo) ---
  sendPushNotification(tenantId: string, dto: SendPushNotificationDto) {
    void tenantId;
    console.log(
      `[PushNotification] Dispatching push notification to token ${dto.targetDeviceToken}`,
    );
    return Promise.resolve({
      success: true,
      notificationId: `PUSH-${Date.now()}`,
      title: dto.title,
      status: 'DELIVERED',
    });
  }
}
