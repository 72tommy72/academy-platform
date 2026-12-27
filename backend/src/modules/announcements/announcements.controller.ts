import {
  Body,
  Controller,
  Delete,
  Get,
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
  Roles,
} from 'src/common/decorators/auth.decorators';
import { Role } from 'src/common/enums/role.enum';
import { PaginationQueryDto } from 'src/common/pagination';
import { Idempotent } from '../../infra/idempotency/idempotency.interceptor';
import { AnnouncementsService } from './announcements.service';
import {
  CreateAnnouncementDto,
  UpdateAnnouncementDto,
} from './dto/announcement.dto';

@ApiTags('Announcements')
@Controller()
export class AnnouncementsController {
  constructor(private readonly announcements: AnnouncementsService) {}

  /** A course's announcements, newest first (its students, instructor, admins) */
  @Get('courses/:courseId/announcements')
  list(
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Query() query: PaginationQueryDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.announcements.list(courseId, user, query);
  }

  /** [Instructor] Write to every student of my course (in-app, push, live); 3 a day */
  @Roles(Role.INSTRUCTOR, Role.ADMIN)
  @Idempotent()
  @Post('courses/:courseId/announcements')
  create(
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Body() body: CreateAnnouncementDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.announcements.create(courseId, body, user);
  }

  /** [Instructor] Fix an announcement (students aren't notified again) */
  @Roles(Role.INSTRUCTOR, Role.ADMIN)
  @Patch('announcements/:id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateAnnouncementDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.announcements.update(id, body, user);
  }

  @Roles(Role.INSTRUCTOR, Role.ADMIN)
  @Delete('announcements/:id')
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.announcements.remove(id, user);
  }
}
