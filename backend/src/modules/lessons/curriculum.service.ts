import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuthUser } from 'src/common/decorators/auth.decorators';
import { assertCanEditCourse } from '../courses/course-permissions';
import { Course } from '../courses/entities/course.entity';
import {
  CourseAccess,
  CourseAccessService,
} from '../enrollments/course-access.service';
import { Lesson } from './entities/lesson.entity';
import { Section } from './entities/section.entity';
import {
  CreateSectionDto,
  ReorderCurriculumDto,
  UpdateSectionDto,
} from './dto/lesson.dto';

@Injectable()
export class CurriculumService {
  constructor(
    @InjectRepository(Section) private readonly sections: Repository<Section>,
    @InjectRepository(Lesson) private readonly lessons: Repository<Lesson>,
    @InjectRepository(Course) private readonly courses: Repository<Course>,
    private readonly access: CourseAccessService,
  ) {}

  // ---------------------------------------------------------------------------
  // Read
  // ---------------------------------------------------------------------------

  async getCurriculum(courseId: string, viewer?: AuthUser) {
    const access = await this.access.resolve(courseId, viewer);
    return this.getOutline(courseId, access);
  }

  /**
   * Sections with their lessons' outline (never content or video URLs).
   * `locked` tells the UI which lessons the viewer can't open yet.
   */
  async getOutline(
    courseId: string,
    access: Pick<CourseAccess, 'hasFullAccess'>,
  ) {
    const [sections, lessons] = await Promise.all([
      this.sections.find({
        where: { courseId },
        select: { id: true, title: true, order: true },
        order: { order: 'ASC', createdAt: 'ASC' },
      }),
      this.lessons.find({
        where: { courseId },
        select: {
          id: true,
          title: true,
          type: true,
          order: true,
          isFreePreview: true,
          durationSeconds: true,
          sectionId: true,
        },
        order: { order: 'ASC', createdAt: 'ASC' },
      }),
    ]);

    return sections.map((section) => ({
      ...section,
      lessons: lessons
        .filter((lesson) => lesson.sectionId === section.id)
        .map(({ sectionId: _sectionId, ...lesson }) => ({
          ...lesson,
          locked: !access.hasFullAccess && !lesson.isFreePreview,
        })),
    }));
  }

  /** Lesson ids of a course in reading order (sections, then lessons). */
  async orderedLessonIds(courseId: string): Promise<string[]> {
    const rows = await this.lessons
      .createQueryBuilder('lesson')
      .innerJoin('lesson.section', 'section')
      .select('lesson.id', 'id')
      .where('lesson.courseId = :courseId', { courseId })
      .orderBy('section.order', 'ASC')
      .addOrderBy('section.createdAt', 'ASC')
      .addOrderBy('lesson.order', 'ASC')
      .addOrderBy('lesson.createdAt', 'ASC')
      .getRawMany<{ id: string }>();
    return rows.map((r) => r.id);
  }

  // ---------------------------------------------------------------------------
  // Sections
  // ---------------------------------------------------------------------------

  async createSection(courseId: string, dto: CreateSectionDto, user: AuthUser) {
    await this.courseForEdit(courseId, user);
    const order = dto.order ?? (await this.nextSectionOrder(courseId));
    return this.sections.save(
      this.sections.create({ courseId, title: dto.title, order }),
    );
  }

  async updateSection(id: string, dto: UpdateSectionDto, user: AuthUser) {
    const section = await this.sectionForEdit(id, user);
    if (dto.title !== undefined) section.title = dto.title;
    if (dto.order !== undefined) section.order = dto.order;
    const { course: _course, ...saved } = await this.sections.save(section);
    return saved;
  }

  /** Only empty sections can be deleted (so lessons are never lost by accident). */
  async deleteSection(id: string, user: AuthUser) {
    const section = await this.sectionForEdit(id, user);
    if (await this.lessons.exists({ where: { sectionId: id } })) {
      throw new ConflictException(
        'Move or delete the lessons of this section first',
      );
    }
    await this.sections.delete(id);
    return { message: 'Section deleted', id: section.id };
  }

  /**
   * Re-order the whole curriculum at once. Every section and every lesson of
   * the course must appear exactly once; lessons can move between sections.
   */
  async reorder(courseId: string, dto: ReorderCurriculumDto, user: AuthUser) {
    await this.courseForEdit(courseId, user);

    const [sections, lessons] = await Promise.all([
      this.sections.find({ where: { courseId }, select: { id: true } }),
      this.lessons.find({ where: { courseId }, select: { id: true } }),
    ]);

    const sameSet = (a: string[], b: string[]) =>
      a.length === b.length && new Set([...a, ...b]).size === a.length;

    const sectionIds = dto.sections.map((s) => s.id);
    const lessonIds = dto.sections.flatMap((s) => s.lessonIds);
    if (
      !sameSet(
        sectionIds,
        sections.map((s) => s.id),
      )
    ) {
      throw new BadRequestException(
        'sections must list every section of the course exactly once',
      );
    }
    if (
      !sameSet(
        lessonIds,
        lessons.map((l) => l.id),
      )
    ) {
      throw new BadRequestException(
        'lessonIds must list every lesson of the course exactly once',
      );
    }

    await this.sections.manager.transaction(async (tx) => {
      for (const [sectionIndex, section] of dto.sections.entries()) {
        await tx.update(Section, section.id, { order: sectionIndex });
        for (const [lessonIndex, lessonId] of section.lessonIds.entries()) {
          await tx.update(Lesson, lessonId, {
            sectionId: section.id,
            order: lessonIndex,
          });
        }
      }
    });

    return this.getOutline(courseId, { hasFullAccess: true });
  }

  // ---------------------------------------------------------------------------
  // Helpers shared with LessonService
  // ---------------------------------------------------------------------------

  async courseForEdit(courseId: string, user: AuthUser) {
    const course = await this.courses.findOne({
      where: { id: courseId },
      select: { id: true, title: true, teacherId: true, status: true },
    });
    if (!course) throw new NotFoundException('Course not found');
    assertCanEditCourse(course, user);
    return course;
  }

  async sectionForEdit(id: string, user: AuthUser) {
    const section = await this.sections.findOne({
      where: { id },
      relations: { course: true },
    });
    if (!section) throw new NotFoundException('Section not found');
    assertCanEditCourse(section.course, user);
    return section;
  }

  private async nextSectionOrder(courseId: string) {
    const row = await this.sections
      .createQueryBuilder('section')
      .select('MAX(section.order)', 'max')
      .where('section.courseId = :courseId', { courseId })
      .getRawOne<{ max: number | null }>();
    return row?.max === null || row?.max === undefined
      ? 0
      : Number(row.max) + 1;
  }
}
