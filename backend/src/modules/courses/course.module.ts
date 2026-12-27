import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Category } from '../categories/entities/category.entity';
import { WishlistItem } from '../commerce/entities/wishlist-item.entity';
import { QuizQuestion } from '../quizzes/entities/quiz-question.entity';
import { Enrollment } from '../enrollments/entities/enrollment.entity';
import { EnrollmentModule } from '../enrollments/enrollment.module';
import { Lesson } from '../lessons/entities/lesson.entity';
import { LessonModule } from '../lessons/lesson.module';
import { UploadModule } from '../uploads/upload.module';
import { User } from '../users/entities/user.entity';
import { CourseStatsService } from './course-stats.service';
import {
  CourseController,
  DeletedCoursesController,
} from './course.controller';
import { CourseOwnerListener } from './course-owner.listener';
import { CourseService } from './course.service';
import { Course } from './entities/course.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Course,
      Category,
      User,
      Lesson,
      Enrollment,
      QuizQuestion,
      WishlistItem,
    ]),
    EnrollmentModule,
    LessonModule,
    UploadModule,
  ],
  controllers: [CourseController, DeletedCoursesController],
  providers: [CourseService, CourseStatsService, CourseOwnerListener],
  exports: [CourseService, CourseStatsService],
})
export class CourseModule {}
