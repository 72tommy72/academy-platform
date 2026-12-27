import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  CurrentUser,
  Public,
  Roles,
} from 'src/common/decorators/auth.decorators';
import { Role } from 'src/common/enums/role.enum';
import { DashboardService } from './dashboard.service';

@ApiTags('Dashboards')
@Controller()
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  /** [Instructor] My courses, students, ratings, revenue and trends */
  @Roles(Role.INSTRUCTOR, Role.ADMIN)
  @Get('dashboard/instructor')
  instructor(@CurrentUser('id') userId: string) {
    return this.dashboard.instructor(userId);
  }

  /** [Admin] Platform-wide figures */
  @Roles(Role.ADMIN)
  @Get('dashboard/admin')
  admin() {
    return this.dashboard.admin();
  }

  /** Public instructor page: bio, stats and published courses */
  @Public()
  @Get('instructors/:id')
  instructorProfile(@Param('id', ParseUUIDPipe) id: string) {
    return this.dashboard.instructorProfile(id);
  }
}
