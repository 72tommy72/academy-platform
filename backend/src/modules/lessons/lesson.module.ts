import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AssignmentSubmission } from '../assignments/entities/assignment-submission.entity';
import { Course } from '../courses/entities/course.entity';
import { EnrollmentModule } from '../enrollments/enrollment.module';
import { Enrollment } from '../enrollments/entities/enrollment.entity';
import { QuizAttempt } from '../quizzes/entities/quiz-attempt.entity';
import { QuizQuestion } from '../quizzes/entities/quiz-question.entity';
import { UploadModule } from '../uploads/upload.module';
import { CurriculumController } from './curriculum.controller';
import { CurriculumService } from './curriculum.service';
import { LessonProgress } from './entities/lesson-progress.entity';
import { Lesson } from './entities/lesson.entity';
import { Section } from './entities/section.entity';
import { LessonController } from './lesson.controller';
import { LessonService } from './lesson.service';
import { MediaWebhookController } from './media-webhook.controller';
import { ProgressService } from './progress.service';
import { VideoProcessingService } from './video-processing.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Section,
      Lesson,
      LessonProgress,
      Course,
      Enrollment,
      QuizQuestion,
      QuizAttempt,
      AssignmentSubmission,
    ]),
    EnrollmentModule,
    UploadModule,
  ],
  controllers: [CurriculumController, LessonController, MediaWebhookController],
  providers: [
    CurriculumService,
    LessonService,
    ProgressService,
    VideoProcessingService,
  ],
  exports: [CurriculumService, LessonService, ProgressService],
})
export class LessonModule {}
