import { Idempotent } from '../../infra/idempotency/idempotency.interceptor';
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
import { AuthUser, CurrentUser } from 'src/common/decorators/auth.decorators';
import { DiscussionsService } from './discussions.service';
import {
  CreateAnswerDto,
  CreateQuestionDto,
  ListQuestionsQuery,
  UpdateQuestionDto,
} from './dto/discussion.dto';
import { Audit } from '../audit/audit.decorator';

@ApiTags('Q&A')
@Controller()
export class DiscussionsController {
  constructor(private readonly discussions: DiscussionsService) {}

  /** Questions of a course (enrolled students, instructor, admins) */
  @Get('courses/:courseId/questions')
  list(
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Query() query: ListQuestionsQuery,
    @CurrentUser() user: AuthUser,
  ) {
    return this.discussions.list(courseId, query, user);
  }

  /** Ask a question (optionally about a lesson) */
  @Idempotent()
  @Post('courses/:courseId/questions')
  ask(
    @Param('courseId', ParseUUIDPipe) courseId: string,
    @Body() body: CreateQuestionDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.discussions.ask(courseId, body, user);
  }

  /** A question with its answers */
  @Get('questions/:id')
  findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.discussions.findOne(id, user);
  }

  /** Edit my question */
  @Patch('questions/:id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: UpdateQuestionDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.discussions.update(id, body, user);
  }

  /** Delete (author, instructor or admin) */
  @Audit('question.deleted', { target: 'question', adminOnly: true })
  @Delete('questions/:id')
  remove(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.discussions.remove(id, user);
  }

  /** Answer a question */
  @Idempotent()
  @Post('questions/:id/answers')
  answer(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: CreateAnswerDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.discussions.answer(id, body, user);
  }

  /** Edit my answer */
  @Patch('answers/:id')
  updateAnswer(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: CreateAnswerDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.discussions.updateAnswer(id, body, user);
  }

  /** Delete an answer (author, instructor or admin) */
  @Audit('answer.deleted', { target: 'answer', adminOnly: true })
  @Delete('answers/:id')
  removeAnswer(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.discussions.removeAnswer(id, user);
  }

  /** Mark the answer that solved the question */
  @HttpCode(HttpStatus.OK)
  @Post('answers/:id/accept')
  accept(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.discussions.accept(id, user);
  }
}
