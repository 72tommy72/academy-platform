import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CourseModule } from '../courses/course.module';
import { Course } from '../courses/entities/course.entity';
import { DiscussionsModule } from '../discussions/discussions.module';
import { Answer } from '../discussions/entities/answer.entity';
import { Question } from '../discussions/entities/question.entity';
import { Review } from '../reviews/entities/review.entity';
import { ReviewModule } from '../reviews/review.module';
import { User } from '../users/entities/user.entity';
import { UsersModule } from '../users/users.module';
import { Report } from './entities/report.entity';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([Report, Course, Review, Question, Answer, User]),
    CourseModule,
    ReviewModule,
    DiscussionsModule,
    UsersModule,
  ],
  controllers: [ReportsController],
  providers: [ReportsService],
})
export class ModerationModule {}
