import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EnrollmentModule } from '../enrollments/enrollment.module';
import { Lesson } from '../lessons/entities/lesson.entity';
import { LessonNote } from './entities/lesson-note.entity';
import { NotesController } from './notes.controller';
import { NotesService } from './notes.service';

@Module({
  imports: [TypeOrmModule.forFeature([LessonNote, Lesson]), EnrollmentModule],
  controllers: [NotesController],
  providers: [NotesService],
})
export class NotesModule {}
