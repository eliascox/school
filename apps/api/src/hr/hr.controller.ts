import {
  Controller,
  Get,
  Post,
  Body,
  UseGuards,
  Request,
} from '@nestjs/common';
import { HrService } from './hr.service';
import { CreateStaffDto, ProcessPayrollDto } from './dto/create-hr.dto';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { AuthGuard } from '@nestjs/passport';
import { Role } from '@prisma/client';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import type { AuthenticatedRequest } from '../auth/authenticated-request.interface';

@ApiTags('HR & Payroll')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Controller('hr')
export class HrController {
  constructor(private readonly hrService: HrService) {}

  @Post('staff')
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.HR)
  @ApiOperation({ summary: 'Add a new teacher/staff member' })
  createStaff(
    @Request() req: AuthenticatedRequest,
    @Body() dto: CreateStaffDto,
  ) {
    return this.hrService.createStaff(req.user.tenantId, dto);
  }

  @Get('staff')
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.HR, Role.ACCOUNTANT)
  @ApiOperation({ summary: 'Get all staff members' })
  findAllStaff(@Request() req: AuthenticatedRequest) {
    return this.hrService.findAllStaff(req.user.tenantId);
  }

  @Post('payroll/process')
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.HR, Role.ACCOUNTANT)
  @ApiOperation({ summary: 'Process monthly payroll for staff' })
  processPayroll(
    @Request() req: AuthenticatedRequest,
    @Body() dto: ProcessPayrollDto,
  ) {
    return this.hrService.processPayroll(req.user.tenantId, dto);
  }
}
