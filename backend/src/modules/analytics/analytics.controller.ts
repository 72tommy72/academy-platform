import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  AuthUser,
  CurrentUser,
  Roles,
} from 'src/common/decorators/auth.decorators';
import { Role } from 'src/common/enums/role.enum';
import { RequireFeature } from '../feature-flags/require-feature.decorator';
import { AnalyticsService } from './analytics.service';
import { AnalyticsQuery, OverviewQuery } from './dto/analytics.dto';

@ApiTags('Analytics')
// Each call can run a dozen aggregate queries (with ?refresh=true)
@Throttle({ default: { limit: 30, ttl: 60_000 } })
@RequireFeature('instructor_analytics')
@Roles(Role.INSTRUCTOR, Role.ADMIN)
@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  /** [Instructor/admin] All my courses at a glance: students, activity, completion, revenue, work to do */
  @Get('overview')
  overview(@CurrentUser() user: AuthUser, @Query() query: OverviewQuery) {
    return this.analytics.overview(user, query.instructorId, query.refresh);
  }

  /**
   * [Course instructor/admin] One course in depth: funnel, lesson by lesson
   * completion and drop-off, quizzes (hardest questions), assignments, live
   * attendance, 12-month trend and reviews. Cached for 5 minutes.
   */
  @Get('courses/:courseId')
  course(
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @CurrentUser() user: AuthUser,
    @Query() query: AnalyticsQuery,
  ) {
    return this.analytics.course(courseId, user, query.refresh);
  }
}
