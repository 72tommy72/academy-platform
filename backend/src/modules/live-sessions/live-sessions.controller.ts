import {
  Body,
  Controller,
  Get,
  HttpCode,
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
import { Idempotent } from '../../infra/idempotency/idempotency.interceptor';
import { Audit } from '../audit/audit.decorator';
import { RequireFeature } from '../feature-flags/require-feature.decorator';
import {
  CreateLiveSessionDto,
  ListLiveSessionsQuery,
  UpdateLiveSessionDto,
} from './dto/live-session.dto';
import { LiveSessionsService } from './live-sessions.service';
import { MeetingProviders } from './providers/meeting-providers';

@ApiTags('Live sessions')
@RequireFeature('live_sessions')
@Controller()
export class LiveSessionsController {
  constructor(
    private readonly live: LiveSessionsService,
    private readonly providers: MeetingProviders,
  ) {}

  /** [Instructor/admin] Providers new sessions can use here, and the default */
  @Roles(Role.INSTRUCTOR, Role.ADMIN)
  @Get('live-sessions/providers')
  listProviders() {
    return {
      available: this.providers.available(),
      default: this.providers.defaultKind(),
    };
  }

  /** Upcoming sessions of the courses I'm enrolled in or teach (soonest first) */
  @Get('live-sessions/mine')
  mine(@CurrentUser() user: AuthUser, @Query() query: ListLiveSessionsQuery) {
    return this.live.mine(user, query);
  }

  /** A course's live sessions: `when=upcoming` (default) or `past`; participants also see recordings */
  @Public()
  @Get('courses/:courseId/live-sessions')
  list(
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Query() query: ListLiveSessionsQuery,
    @CurrentUser() user?: AuthUser,
  ) {
    return this.live.listForCourse(courseId, query, user);
  }

  /** [Course instructor/admin] Schedule a live session; enrolled students are notified */
  @Audit('live_session.created', {
    target: 'live_session',
    targetId: 'response',
    body: ['title', 'startsAt', 'durationMinutes', 'provider'],
  })
  @Idempotent()
  @Roles(Role.INSTRUCTOR, Role.ADMIN)
  @Post('courses/:courseId/live-sessions')
  create(
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Body() body: CreateLiveSessionDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.live.create(courseId, body, user);
  }

  /** One live session (same visibility as its course) */
  @Public()
  @Get('live-sessions/:id')
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user?: AuthUser,
  ) {
    return this.live.findOne(id, user);
  }

  /** [Course instructor/admin] Edit, reschedule (students are notified) or add the recording */
  @Audit('live_session.updated', {
    target: 'live_session',
    body: ['title', 'startsAt', 'durationMinutes', 'provider', 'recordingUrl'],
  })
  @Roles(Role.INSTRUCTOR, Role.ADMIN)
  @Patch('live-sessions/:id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateLiveSessionDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.live.update(id, body, user);
  }

  /** [Course instructor/admin] Cancel an upcoming session; students are notified */
  @Audit('live_session.cancelled', { target: 'live_session' })
  @Roles(Role.INSTRUCTOR, Role.ADMIN)
  @HttpCode(200)
  @Post('live-sessions/:id/cancel')
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.live.cancel(id, user);
  }

  /**
   * The meeting link: participants from 15 minutes before the start until
   * the end (recorded as attendance); the instructor any time before the end,
   * with the host link
   */
  @HttpCode(200)
  @Post('live-sessions/:id/join')
  join(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.live.join(id, user);
  }

  /** [Course instructor/admin] Who joined, with the attendance rate */
  @Roles(Role.INSTRUCTOR, Role.ADMIN)
  @Get('live-sessions/:id/attendance')
  attendance(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: ListLiveSessionsQuery,
    @CurrentUser() user: AuthUser,
  ) {
    return this.live.attendanceOf(id, user, query);
  }
}
