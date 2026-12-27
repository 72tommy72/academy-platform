import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EnrollmentModule } from '../enrollments/enrollment.module';
import { Lesson } from '../lessons/entities/lesson.entity';
import { LessonModule } from '../lessons/lesson.module';
import { NotificationModule } from '../notifications/notification.module';
import { UploadModule } from '../uploads/upload.module';
import { AssignmentsController } from './assignments.controller';
import { AssignmentsService } from './assignments.service';
import { AssignmentSubmission } from './entities/assignment-submission.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([AssignmentSubmission, Lesson]),
    EnrollmentModule,
    LessonModule,
    NotificationModule,
    UploadModule,
  ],
  controllers: [AssignmentsController],
  providers: [AssignmentsService],
  exports: [AssignmentsService],
})
export class AssignmentsModule {}
