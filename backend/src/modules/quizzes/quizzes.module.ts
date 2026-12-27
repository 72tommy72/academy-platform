import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EnrollmentModule } from '../enrollments/enrollment.module';
import { Lesson } from '../lessons/entities/lesson.entity';
import { LessonModule } from '../lessons/lesson.module';
import { QuizAttempt } from './entities/quiz-attempt.entity';
import { QuizQuestion } from './entities/quiz-question.entity';
import { QuizzesController } from './quizzes.controller';
import { QuizzesService } from './quizzes.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([QuizQuestion, QuizAttempt, Lesson]),
    EnrollmentModule,
    LessonModule,
  ],
  controllers: [QuizzesController],
  providers: [QuizzesService],
})
export class QuizzesModule {}
