import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EnrollmentModule } from '../enrollments/enrollment.module';
import { Lesson } from '../lessons/entities/lesson.entity';
import { DiscussionsController } from './discussions.controller';
import { DiscussionsService } from './discussions.service';
import { Answer } from './entities/answer.entity';
import { Question } from './entities/question.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([Question, Answer, Lesson]),
    EnrollmentModule,
  ],
  controllers: [DiscussionsController],
  providers: [DiscussionsService],
  exports: [DiscussionsService],
})
export class DiscussionsModule {}
