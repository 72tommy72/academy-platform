import { Locale } from 'src/common/i18n/locale';
import { RequestLocale } from 'src/common/i18n/locale.decorator';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  AuthUser,
  CurrentUser,
  Public,
  Roles,
} from 'src/common/decorators/auth.decorators';
import { Role } from 'src/common/enums/role.enum';
import { PaginationQueryDto } from 'src/common/pagination';
import { CourseService } from './course.service';
import {
  CreateCourseDto,
  ListCoursesQuery,
  ListMyCoursesQuery,
  RejectCourseDto,
  RelatedCoursesQuery,
  UpdateCourseDto,
} from './dto/course.dto';
import { Audit } from '../audit/audit.decorator';

@ApiTags('Courses')
@Controller('courses')
export class CourseController {
  constructor(private readonly courseService: CourseService) {}

  /** Course catalog (published). Filters, search and sorting via query params */
  @Public()
  @Get()
  findAll(@Query() query: ListCoursesQuery, @CurrentUser() viewer?: AuthUser) {
    return this.courseService.findAll(query, viewer);
  }

  /** [Instructor] My courses, every status */
  @Roles(Role.INSTRUCTOR, Role.ADMIN)
  @Get('mine')
  findMine(
    @CurrentUser('id') userId: string,
    @Query() query: ListMyCoursesQuery,
  ) {
    return this.courseService.findMine(userId, query);
  }

  /**
   * Courses to show under this one: bought together with it, then popular in
   * its category (`relatedBecause`); signed in, without the viewer's own
   */
  @Public()
  @Get(':idOrSlug/related')
  related(
    @Param('idOrSlug') idOrSlug: string,
    @Query() query: RelatedCoursesQuery,
    @CurrentUser() user?: AuthUser,
  ) {
    return this.courseService.related(idOrSlug, query.limit, user);
  }

  /** Course page by id or slug: details, `promo` video, curriculum outline, viewer access */
  @Public()
  @Get(':idOrSlug')
  findOne(
    @Param('idOrSlug') idOrSlug: string,
    @CurrentUser() viewer?: AuthUser,
  ) {
    return this.courseService.findOnePublic(idOrSlug, viewer);
  }

  /** [Instructor] Create a draft course */
  @Roles(Role.INSTRUCTOR, Role.ADMIN)
  @Post()
  create(@Body() body: CreateCourseDto, @CurrentUser() user: AuthUser) {
    return this.courseService.create(body, user);
  }

  /** [Owner] Edit course details (not while it is under review) */
  @Roles(Role.INSTRUCTOR, Role.ADMIN)
  @Patch(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateCourseDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.courseService.update(id, body, user);
  }

  /** [Owner] Delete a course without students (otherwise archive it) */
  @Roles(Role.INSTRUCTOR, Role.ADMIN)
  @Audit('course.deleted', { target: 'course', adminOnly: true })
  @Delete(':id')
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.courseService.delete(id, user);
  }

  // ----- Review workflow -----

  /** [Owner] What's left before the course can be submitted for review (each rule, with the lesson to fix) */
  @Roles(Role.INSTRUCTOR, Role.ADMIN)
  @Get(':id/publishing-checklist')
  checklist(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @RequestLocale() locale: Locale,
  ) {
    return this.courseService.checklist(id, user, locale);
  }

  /** [Owner] Submit a draft/rejected course for admin review */
  @Roles(Role.INSTRUCTOR, Role.ADMIN)
  @HttpCode(HttpStatus.OK)
  @Post(':id/submit')
  submit(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.courseService.submitForReview(id, user);
  }

  /** [Admin] Approve and publish a course under review */
  @Roles(Role.ADMIN)
  @HttpCode(HttpStatus.OK)
  @Audit('course.approved', { target: 'course' })
  @Post(':id/approve')
  approve(@Param('id', ParseUUIDPipe) id: string) {
    return this.courseService.approve(id);
  }

  /** [Admin] Send a course back to its instructor with a reason */
  @Roles(Role.ADMIN)
  @HttpCode(HttpStatus.OK)
  @Audit('course.rejected', { target: 'course', body: ['reason'] })
  @Post(':id/reject')
  reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: RejectCourseDto,
  ) {
    return this.courseService.reject(id, body.reason);
  }

  /** [Owner] Hide a published course from the catalog (students keep access) */
  @Roles(Role.INSTRUCTOR, Role.ADMIN)
  @HttpCode(HttpStatus.OK)
  @Audit('course.archived', { target: 'course', adminOnly: true })
  @Post(':id/archive')
  archive(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.courseService.archive(id, user);
  }

  /** [Owner] Put an archived course back in the catalog */
  @Roles(Role.INSTRUCTOR, Role.ADMIN)
  @HttpCode(HttpStatus.OK)
  @Audit('course.restored', { target: 'course', adminOnly: true })
  @Post(':id/restore')
  restore(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.courseService.restore(id, user);
  }
}

@ApiTags('Admin')
@Roles(Role.ADMIN)
@Controller('admin/deleted-courses')
export class DeletedCoursesController {
  constructor(private readonly courseService: CourseService) {}

  /** [Admin] Deleted courses, kept COURSE_PURGE_DAYS before being purged */
  @Get()
  findAll(@Query() query: PaginationQueryDto) {
    return this.courseService.findDeleted(query);
  }

  /** [Admin] Bring a deleted course back (with its lessons, students and reviews) */
  @Audit('course.recovered', { target: 'course' })
  @HttpCode(HttpStatus.OK)
  @Post(':id/recover')
  recover(@Param('id', ParseUUIDPipe) id: string) {
    return this.courseService.recover(id);
  }
}
