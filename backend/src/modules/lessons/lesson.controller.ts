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
  Put,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import {
  AuthUser,
  CurrentUser,
  Public,
  Roles,
} from 'src/common/decorators/auth.decorators';
import { Role } from 'src/common/enums/role.enum';
import { UploadInterceptor } from 'src/modules/uploads/upload.interceptor';
import { LessonService } from './lesson.service';
import { ProgressService } from './progress.service';
import {
  AttachVideoDto,
  CreateLessonDto,
  SaveLessonPositionDto,
  UpdateLessonDto,
} from './dto/lesson.dto';

@ApiTags('Lessons')
@Controller()
export class LessonController {
  constructor(
    private readonly lessonService: LessonService,
    private readonly progressService: ProgressService,
  ) {}

  /** [Owner] Add a lesson to a section (multipart: fields + optional "video" file) */
  @Roles(Role.INSTRUCTOR, Role.ADMIN)
  @Post('sections/:sectionId/lessons')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(UploadInterceptor('video', 'video'))
  create(
    @Param('sectionId', ParseUUIDPipe) sectionId: string,
    @Body() body: CreateLessonDto,
    @CurrentUser() user: AuthUser,
    @UploadedFile() video?: Express.Multer.File,
  ) {
    return this.lessonService.create(sectionId, body, user, video);
  }

  /** Full lesson for free previews, enrolled students, the owner and admins */
  @Public()
  @Get('lessons/:id')
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() viewer?: AuthUser,
  ) {
    return this.lessonService.getOne(id, viewer);
  }

  /** [Owner] Edit a lesson; a new "video" replaces the old one */
  @Roles(Role.INSTRUCTOR, Role.ADMIN)
  @Patch('lessons/:id')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(UploadInterceptor('video', 'video'))
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateLessonDto,
    @CurrentUser() user: AuthUser,
    @UploadedFile() video?: Express.Multer.File,
  ) {
    return this.lessonService.update(id, body, user, video);
  }

  /**
   * [Owner] Signed parameters to upload the lesson video straight from the
   * browser to Cloudinary — the way to upload large videos. POST the returned
   * `fields` + the file to `uploadUrl`, then call `PUT /lessons/:id/video`.
   */
  @Roles(Role.INSTRUCTOR, Role.ADMIN)
  @HttpCode(HttpStatus.OK)
  @Post('lessons/:id/video/upload-url')
  videoUploadUrl(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.lessonService.directVideoUpload(id, user);
  }

  /** [Owner] Attach the video uploaded with the signed parameters */
  @Roles(Role.INSTRUCTOR, Role.ADMIN)
  @Put('lessons/:id/video')
  attachVideo(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: AttachVideoDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.lessonService.attachVideo(id, body, user);
  }

  /** [Owner] Delete a lesson (and its files) */
  @Roles(Role.INSTRUCTOR, Role.ADMIN)
  @Delete('lessons/:id')
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.lessonService.delete(id, user);
  }

  // ----- Resources -----

  /** [Owner] Attach a downloadable file (PDF / image) to a lesson */
  @Roles(Role.INSTRUCTOR, Role.ADMIN)
  @Post('lessons/:id/resources')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(UploadInterceptor('file', 'resource'))
  addResource(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: Express.Multer.File,
    @CurrentUser() user: AuthUser,
  ) {
    return this.lessonService.addResource(id, file, user);
  }

  /** [Owner] Remove a downloadable file */
  @Roles(Role.INSTRUCTOR, Role.ADMIN)
  @Delete('lessons/:id/resources/:resourceId')
  removeResource(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('resourceId', ParseUUIDPipe) resourceId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.lessonService.removeResource(id, resourceId, user);
  }

  // ----- Progress (enrolled students) -----

  /** Save the current video position ("continue watching") */
  @Put('lessons/:id/progress')
  savePosition(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SaveLessonPositionDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.progressService.savePosition(id, user, body.positionSeconds);
  }

  /** Mark a lesson as completed — returns the updated course progress */
  @HttpCode(HttpStatus.OK)
  @Post('lessons/:id/complete')
  complete(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.progressService.markComplete(id, user, true);
  }

  /** Un-mark a completed lesson */
  @Delete('lessons/:id/complete')
  uncomplete(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.progressService.markComplete(id, user, false);
  }

  /** My progress in a course, lesson by lesson */
  @Get('courses/:courseId/progress')
  courseProgress(
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.progressService.getCourseProgress(courseId, user);
  }
}
