import { Idempotent } from '../../infra/idempotency/idempotency.interceptor';
import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  AuthUser,
  CurrentUser,
  Roles,
} from 'src/common/decorators/auth.decorators';
import { Role } from 'src/common/enums/role.enum';
import { PaginationQueryDto } from 'src/common/pagination';
import { EnrollmentService } from './enrollment.service';
import {
  CreateEnrollmentDto,
  ListEnrollmentsQuery,
  ListMyEnrollmentsQuery,
} from './dto/enrollment.dto';

@ApiTags('Enrollments')
@Controller('enrollments')
export class EnrollmentController {
  constructor(private readonly enrollmentService: EnrollmentService) {}

  /** Enroll the logged-in user in a course. */
  @Idempotent()
  @Post()
  enroll(
    @CurrentUser() user: AuthUser,
    @Body()
    body: CreateEnrollmentDto,
  ) {
    return this.enrollmentService.enroll(user, body.courseId);
  }

  /** My learning (tab: ?status=in_progress|completed), with the lesson to continue and the certificate */
  @Get('me')
  findMine(
    @CurrentUser('id') userId: string,
    @Query() query: ListMyEnrollmentsQuery,
  ) {
    return this.enrollmentService.findMine(userId, query);
  }

  /** Students of a course (its instructor or admin). */
  @Roles(Role.INSTRUCTOR, Role.ADMIN)
  @Get('course/:courseId')
  findByCourse(
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @CurrentUser() user: AuthUser,
    @Query() query: PaginationQueryDto,
  ) {
    return this.enrollmentService.findByCourse(courseId, user, query);
  }

  @Roles(Role.ADMIN)
  @Get()
  findAll(
    @Query()
    query: ListEnrollmentsQuery,
  ) {
    return this.enrollmentService.findAll(query);
  }

  @Get(':id')
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.enrollmentService.findOne(id, user);
  }

  @Delete(':id')
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.enrollmentService.remove(id, user);
  }
}
