import { 
  Controller, 
  Post, 
  Get, 
  Body, 
  Param, 
  Req, 
  Headers,
  HttpCode, 
  HttpStatus 
} from '@nestjs/common';
import { SchoolsService } from './schools.service';
import { RegisterSchoolDto } from './dto/register-school.dto';
import type { Request } from 'express';

@Controller('api/v1/schools')
export class SchoolsController {
  constructor(private readonly schoolsService: SchoolsService) {}

  /**
   * Public: School Registration from Desktop Client
   */
  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  async registerSchool(@Body() dto: RegisterSchoolDto, @Req() req: Request) {
    const ipAddress = (req.headers['x-forwarded-for'] as string) || req.ip || '127.0.0.1';
    return this.schoolsService.registerSchool(dto, ipAddress);
  }

  /**
   * Status Polling Endpoint (Redacts licenseKey & signedToken unless bound active device fingerprint matches)
   */
  @Get('status/:schoolCode')
  async getSchoolStatus(
    @Param('schoolCode') schoolCode: string,
    @Headers('x-device-fingerprint') deviceFingerprint?: string,
  ) {
    return this.schoolsService.getSchoolStatus(schoolCode, deviceFingerprint);
  }
}
