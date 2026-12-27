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
import { AuthUser, CurrentUser } from 'src/common/decorators/auth.decorators';
import { Idempotent } from '../../infra/idempotency/idempotency.interceptor';
import {
  CreateNoteDto,
  ListCourseNotesQuery,
  UpdateNoteDto,
} from './dto/note.dto';
import { NotesService } from './notes.service';

@ApiTags('Notes')
@Controller()
export class NotesController {
  constructor(private readonly notes: NotesService) {}

  /** My notes on a lesson (video notes in the order of the video) */
  @Get('lessons/:lessonId/notes')
  forLesson(
    @Param('lessonId', ParseUUIDPipe) lessonId: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.notes.forLesson(lessonId, user);
  }

  /** Take a note on a lesson `{ body, positionSeconds? }` (enrolled students) */
  @Idempotent()
  @Post('lessons/:lessonId/notes')
  create(
    @Param('lessonId', ParseUUIDPipe) lessonId: string,
    @Body() body: CreateNoteDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.notes.create(lessonId, body, user);
  }

  /** All my notes in a course, in curriculum order, with their lesson; `search` */
  @Get('courses/:courseId/notes')
  forCourse(
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Query() query: ListCourseNotesQuery,
    @CurrentUser() user: AuthUser,
  ) {
    return this.notes.forCourse(courseId, user, query);
  }

  @Patch('notes/:id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateNoteDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.notes.update(id, body, user);
  }

  @Delete('notes/:id')
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.notes.remove(id, user);
  }
}
