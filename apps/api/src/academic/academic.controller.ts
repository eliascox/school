import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Delete,
  UseGuards,
  Request,
} from '@nestjs/common';
import { AcademicService } from './academic.service';
import {
  CreateClassDto,
  CreateSectionDto,
  CreateSubjectDto,
} from './dto/create-academic.dto';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { AuthGuard } from '@nestjs/passport';
import { Role } from '@prisma/client';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import type { AuthenticatedRequest } from '../auth/authenticated-request.interface';

@ApiTags('Academic')
@ApiBearerAuth()
@UseGuards(AuthGuard('jwt'), RolesGuard)
@Controller('academic')
export class AcademicController {
  constructor(private readonly academicService: AcademicService) {}

  // --- CLASSES ---
  @Post('classes')
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.TEACHER)
  @ApiOperation({ summary: 'Create a new class' })
  createClass(
    @Request() req: AuthenticatedRequest,
    @Body() dto: CreateClassDto,
  ) {
    return this.academicService.createClass(req.user.tenantId, dto);
  }

  @Get('classes')
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.TEACHER, Role.STUDENT, Role.PARENT)
  @ApiOperation({ summary: 'Get all classes for current school' })
  findAllClasses(@Request() req: AuthenticatedRequest) {
    return this.academicService.findAllClasses(req.user.tenantId);
  }

  @Get('classes/:id')
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.TEACHER, Role.STUDENT, Role.PARENT)
  @ApiOperation({ summary: 'Get details of a specific class' })
  findOneClass(@Request() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.academicService.findOneClass(req.user.tenantId, id);
  }

  @Delete('classes/:id')
  @Roles(Role.SUPER_ADMIN, Role.ADMIN)
  @ApiOperation({ summary: 'Delete a class' })
  deleteClass(@Request() req: AuthenticatedRequest, @Param('id') id: string) {
    return this.academicService.deleteClass(req.user.tenantId, id);
  }

  // --- SECTIONS ---
  @Post('sections')
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.TEACHER)
  @ApiOperation({ summary: 'Create a new section under a class' })
  createSection(
    @Request() req: AuthenticatedRequest,
    @Body() dto: CreateSectionDto,
  ) {
    return this.academicService.createSection(req.user.tenantId, dto);
  }

  @Get('classes/:classId/sections')
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.TEACHER, Role.STUDENT, Role.PARENT)
  @ApiOperation({ summary: 'Get all sections for a class' })
  findSectionsByClass(
    @Request() req: AuthenticatedRequest,
    @Param('classId') classId: string,
  ) {
    return this.academicService.findSectionsByClass(req.user.tenantId, classId);
  }

  // --- SUBJECTS ---
  @Post('subjects')
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.TEACHER)
  @ApiOperation({ summary: 'Create a new subject' })
  createSubject(
    @Request() req: AuthenticatedRequest,
    @Body() dto: CreateSubjectDto,
  ) {
    return this.academicService.createSubject(req.user.tenantId, dto);
  }

  @Get('subjects')
  @Roles(Role.SUPER_ADMIN, Role.ADMIN, Role.TEACHER, Role.STUDENT, Role.PARENT)
  @ApiOperation({ summary: 'Get all subjects for current school' })
  findAllSubjects(@Request() req: AuthenticatedRequest) {
    return this.academicService.findAllSubjects(req.user.tenantId);
  }
}
