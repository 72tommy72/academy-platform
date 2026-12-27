import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuthUser } from 'src/common/decorators/auth.decorators';
import { escapeLike, paginate, toSkipTake } from 'src/common/pagination';
import { CourseAccessService } from '../enrollments/course-access.service';
import { Lesson } from '../lessons/entities/lesson.entity';
import { LessonType } from '../lessons/lesson.enums';
import {
  CreateNoteDto,
  ListCourseNotesQuery,
  UpdateNoteDto,
} from './dto/note.dto';
import { LessonNote } from './entities/lesson-note.entity';

/** Notes one student can keep on one lesson. */
const MAX_NOTES_PER_LESSON = 200;

/**
 * Private notes students take while learning ("Notes" tab of the player),
 * optionally pinned to a moment of the video. Only their author sees them;
 * they can always be read, even once the course can't be opened any more.
 */
@Injectable()
export class NotesService {
  constructor(
    @InjectRepository(LessonNote)
    private readonly notes: Repository<LessonNote>,
    @InjectRepository(Lesson) private readonly lessons: Repository<Lesson>,
    private readonly access: CourseAccessService,
  ) {}

  /** My notes on a lesson, in the order of the video. */
  async forLesson(lessonId: string, user: AuthUser) {
    await this.lesson(lessonId);
    return this.notes
      .createQueryBuilder('n')
      .where('n.userId = :me AND n.lessonId = :lessonId', {
        me: user.id,
        lessonId,
      })
      .orderBy('n.positionSeconds', 'ASC', 'NULLS LAST')
      .addOrderBy('n.createdAt', 'ASC')
      .addOrderBy('n.id', 'ASC')
      .getMany();
  }

  /** Every note of mine in a course, in curriculum order, with its lesson. */
  async forCourse(
    courseId: string,
    user: AuthUser,
    query: ListCourseNotesQuery,
  ) {
    const qb = this.notes
      .createQueryBuilder('n')
      .innerJoin('n.lesson', 'l')
      .innerJoin('l.section', 's')
      .addSelect(['l.id', 'l.title', 'l.type'])
      .where('n.userId = :me AND n.courseId = :courseId', {
        me: user.id,
        courseId,
      })
      // The curriculum's order (ties by creation), then a unique key so
      // pages never overlap.
      .orderBy('s.order', 'ASC')
      .addOrderBy('s.createdAt', 'ASC')
      .addOrderBy('s.id', 'ASC')
      .addOrderBy('l.order', 'ASC')
      .addOrderBy('l.createdAt', 'ASC')
      .addOrderBy('l.id', 'ASC')
      .addOrderBy('n.positionSeconds', 'ASC', 'NULLS LAST')
      .addOrderBy('n.createdAt', 'ASC')
      .addOrderBy('n.id', 'ASC');
    if (query.search) {
      qb.andWhere('n.body ILIKE :term', {
        term: `%${escapeLike(query.search)}%`,
      });
    }
    const { skip, take } = toSkipTake(query);
    // Joins are many-to-one (one row per note): plain OFFSET / LIMIT.
    const [data, total] = await qb.offset(skip).limit(take).getManyAndCount();
    return paginate(data, total, query);
  }

  /** Enrolled students (and the course's instructor or an admin) take notes. */
  async create(lessonId: string, dto: CreateNoteDto, user: AuthUser) {
    const lesson = await this.lesson(lessonId);
    const access = await this.access.resolve(lesson.courseId, user);
    if (!access.hasFullAccess) {
      throw new ForbiddenException('Enroll in this course to take notes');
    }
    const count = await this.notes.count({
      where: { userId: user.id, lessonId },
    });
    if (count >= MAX_NOTES_PER_LESSON) {
      throw new ConflictException(
        `You can keep up to ${MAX_NOTES_PER_LESSON} notes on a lesson`,
      );
    }
    return this.notes.save(
      this.notes.create({
        userId: user.id,
        lessonId,
        courseId: lesson.courseId,
        body: dto.body,
        positionSeconds:
          lesson.type === LessonType.VIDEO
            ? (dto.positionSeconds ?? null)
            : null,
      }),
    );
  }

  async update(id: string, dto: UpdateNoteDto, user: AuthUser) {
    const note = await this.mine(id, user);
    const lesson = await this.lessons.findOne({
      where: { id: note.lessonId },
      select: { id: true, type: true },
    });
    await this.notes.update(id, {
      ...(dto.body !== undefined && { body: dto.body }),
      ...(dto.positionSeconds !== undefined && {
        positionSeconds:
          lesson?.type === LessonType.VIDEO ? dto.positionSeconds : null,
      }),
    });
    return this.mine(id, user);
  }

  async remove(id: string, user: AuthUser) {
    await this.mine(id, user);
    await this.notes.delete(id);
    return { message: 'Note deleted', id };
  }

  /** Someone else's note is simply not found. */
  private async mine(id: string, user: AuthUser) {
    const note = await this.notes.findOne({
      where: { id, userId: user.id },
    });
    if (!note) throw new NotFoundException('Note not found');
    return note;
  }

  private async lesson(id: string) {
    const lesson = await this.lessons.findOne({
      where: { id },
      select: { id: true, courseId: true, type: true },
    });
    if (!lesson) throw new NotFoundException('Lesson not found');
    return lesson;
  }
}
