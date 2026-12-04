import {
  Controller,
  Get,
  Post,
  Body,
  UseGuards,
  Request,
} from '@nestjs/common';
import { FinanceService } from './finance.service';
import {
  CreateFeeStructureDto,
  ProcessPaymentDto,
} from './dto/create-finance.dto';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { AuthGuard } from '@nestjs/passport';
import { Role } from '@prisma/client';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import type { AuthenticatedRequest } from '../auth/authenticated-request.interface';

@ApiTags('Finance & Payments')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Controller('finance')
export class FinanceController {
  constructor(private readonly financeService: FinanceService) {}

  @Post('fee-structure')
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.ACCOUNTANT)
  @ApiOperation({ summary: 'Create a fee structure for a class' })
  createFeeStructure(
    @Request() req: AuthenticatedRequest,
    @Body() dto: CreateFeeStructureDto,
  ) {
    return this.financeService.createFeeStructure(req.user.tenantId, dto);
  }

  @Post('payments/process')
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.ACCOUNTANT)
  @ApiOperation({
    summary: 'Process fee payment via bKash, Nagad, Stripe or Cash',
  })
  processPayment(
    @Request() req: AuthenticatedRequest,
    @Body() dto: ProcessPaymentDto,
  ) {
    return this.financeService.processPayment(req.user.tenantId, dto);
  }

  @Get('report')
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.ACCOUNTANT)
  @ApiOperation({ summary: 'Get monthly financial summary report' })
  getFinancialReport(@Request() req: AuthenticatedRequest) {
    return this.financeService.getFinancialReport(req.user.tenantId);
  }
}
