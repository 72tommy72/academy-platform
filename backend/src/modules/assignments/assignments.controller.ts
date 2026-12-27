import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import {
  AuthUser,
  CurrentUser,
  Roles,
} from 'src/common/decorators/auth.decorators';
import { Role } from 'src/common/enums/role.enum';
import { Audit } from '../audit/audit.decorator';
import { RequireFeature } from '../feature-flags/require-feature.decorator';
import { UploadInterceptor } from '../uploads/upload.interceptor';
import { AssignmentsService } from './assignments.service';
import {
  ListSubmissionsQuery,
  ReviewSubmissionDto,
  SubmitAssignmentDto,
} from './dto/assignment.dto';

@ApiTags('Assignments')
@RequireFeature('assignments')
@Controller()
export class AssignmentsController {
  constructor(private readonly assignments: AssignmentsService) {}

  /**
   * [Enrolled student] Hand in an assignment (multipart/form-data): `text`,
   * `link` (https) and/or a `file` (PDF, image, ZIP, Office, text). One
   * version can wait for review at a time.
   */
  @Post('lessons/:lessonId/submissions')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(UploadInterceptor('file', 'submission'))
  submit(
    @Param('lessonId', ParseUUIDPipe) lessonId: string,
    @Body() body: SubmitAssignmentDto,
    @CurrentUser() user: AuthUser,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    return this.assignments.submit(lessonId, body, user, file);
  }

  /** My versions of an assignment (newest first), its status and whether I can hand in a new one */
  @Get('lessons/:lessonId/submissions/mine')
  mine(
    @Param('lessonId', ParseUUIDPipe) lessonId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.assignments.mine(lessonId, user);
  }

  /** [Instructor/admin] Submissions of my courses; `status=submitted` is the review queue (oldest first) */
  @Roles(Role.INSTRUCTOR, Role.ADMIN)
  @Get('assignments/submissions')
  list(@CurrentUser() user: AuthUser, @Query() query: ListSubmissionsQuery) {
    return this.assignments.list(user, query);
  }

  /** One submission, with a download link for its file (its student or the course instructor) */
  @Get('assignments/submissions/:id')
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.assignments.findOne(id, user);
  }

  /** [Student] Withdraw a version still waiting for review */
  @Delete('assignments/submissions/:id')
  withdraw(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.assignments.withdraw(id, user);
  }

  /** [Course instructor/admin] Approve (completes the lesson) or ask for changes (feedback required) */
  @Audit('assignment.reviewed', {
    target: 'assignment_submission',
    body: ['status', 'score'],
  })
  @Roles(Role.INSTRUCTOR, Role.ADMIN)
  @HttpCode(200)
  @Post('assignments/submissions/:id/review')
  review(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ReviewSubmissionDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.assignments.review(id, body, user);
  }
}
