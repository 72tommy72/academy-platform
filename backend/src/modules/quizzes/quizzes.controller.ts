import { Idempotent } from '../../infra/idempotency/idempotency.interceptor';
import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  AuthUser,
  CurrentUser,
  Roles,
} from 'src/common/decorators/auth.decorators';
import { Role } from 'src/common/enums/role.enum';
import { QuizzesService } from './quizzes.service';
import { SetQuizDto, SubmitAttemptDto } from './dto/quiz.dto';

@ApiTags('Quizzes')
@Controller('lessons/:id/quiz')
export class QuizzesController {
  constructor(private readonly quizzes: QuizzesService) {}

  /** [Owner] The quiz with its correct answers */
  @Roles(Role.INSTRUCTOR, Role.ADMIN)
  @Get()
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.quizzes.getForOwner(id, user);
  }

  /** [Owner] Replace the quiz questions and passing score */
  @Roles(Role.INSTRUCTOR, Role.ADMIN)
  @Put()
  set(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SetQuizDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.quizzes.setQuiz(id, body, user);
  }

  /** Submit answers; passing completes the lesson and reveals the answers */
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Idempotent()
  @Post('attempts')
  submit(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SubmitAttemptDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.quizzes.submitAttempt(id, body, user);
  }

  /** My previous attempts */
  @Get('attempts')
  attempts(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ) {
    return this.quizzes.myAttempts(id, user);
  }
}
