import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, Repository } from 'typeorm';
import { AuthUser } from 'src/common/decorators/auth.decorators';
import {
  AnswerPostedEvent,
  Events,
  QuestionAskedEvent,
} from 'src/common/events';
import { isAdmin } from 'src/common/ownership';
import { escapeLike, paginate, toSkipTake } from 'src/common/pagination';
import {
  CourseAccess,
  CourseAccessService,
} from '../enrollments/course-access.service';
import { Lesson } from '../lessons/entities/lesson.entity';
import { Answer } from './entities/answer.entity';
import { Question } from './entities/question.entity';
import {
  CreateAnswerDto,
  CreateQuestionDto,
  ListQuestionsQuery,
  UpdateQuestionDto,
} from './dto/discussion.dto';

/**
 * Course Q&A. Readable and writable by enrolled students, the course
 * instructor and admins. The instructor can moderate (delete) any post.
 */
@Injectable()
export class DiscussionsService {
  constructor(
    @InjectRepository(Question)
    private readonly questions: Repository<Question>,
    @InjectRepository(Answer) private readonly answers: Repository<Answer>,
    @InjectRepository(Lesson) private readonly lessons: Repository<Lesson>,
    private readonly access: CourseAccessService,
    private readonly events: EventEmitter2,
  ) {}

  async list(courseId: string, query: ListQuestionsQuery, user: AuthUser) {
    await this.participant(courseId, user);

    const qb = this.questions
      .createQueryBuilder('q')
      .leftJoin('q.author', 'author')
      .addSelect(['author.id', 'author.userName', 'author.avatar'])
      .where('q.courseId = :courseId', { courseId })
      .orderBy('q.createdAt', 'DESC');
    if (query.lessonId)
      qb.andWhere('q.lessonId = :lessonId', { lessonId: query.lessonId });
    if (query.unresolved !== undefined)
      qb.andWhere('q.isResolved = :resolved', { resolved: !query.unresolved });
    if (query.unanswered !== undefined) {
      const awaiting = `(NOT q.isResolved AND NOT EXISTS (SELECT 1 FROM course_answers a WHERE a."questionId" = q.id AND a."isInstructor"))`;
      qb.andWhere(query.unanswered ? awaiting : `NOT ${awaiting}`);
    }
    if (query.search) {
      const term = `%${escapeLike(query.search)}%`;
      qb.andWhere(
        new Brackets((w) =>
          w
            .where('q.title ILIKE :term', { term })
            .orWhere('q.body ILIKE :term', { term }),
        ),
      );
    }
    const { skip, take } = toSkipTake(query);
    const [data, total] = await qb.offset(skip).limit(take).getManyAndCount();
    return paginate(data, total, query);
  }

  async ask(courseId: string, dto: CreateQuestionDto, user: AuthUser) {
    const access = await this.participant(courseId, user);
    if (dto.lessonId) {
      const lesson = await this.lessons.findOne({
        where: { id: dto.lessonId },
        select: { id: true, courseId: true },
      });
      if (!lesson || lesson.courseId !== courseId) {
        throw new BadRequestException(
          'The lesson does not belong to this course',
        );
      }
    }

    const question = await this.questions.save(
      this.questions.create({
        courseId,
        lessonId: dto.lessonId ?? null,
        authorId: user.id,
        title: dto.title,
        body: dto.body,
      }),
    );
    await this.events.emitAsync(Events.QUESTION_ASKED, {
      courseId,
      courseTitle: access.course.title,
      teacherId: access.course.teacherId,
      questionId: question.id,
      questionTitle: question.title,
      authorId: user.id,
    } satisfies QuestionAskedEvent);
    return this.findOne(question.id, user);
  }

  /** A thread with its answers (accepted answer first, then oldest first). */
  async findOne(id: string, user: AuthUser) {
    const question = await this.questions
      .createQueryBuilder('q')
      .leftJoin('q.author', 'author')
      .addSelect(['author.id', 'author.userName', 'author.avatar'])
      .where('q.id = :id', { id })
      .getOne();
    if (!question) throw new NotFoundException('Question not found');
    await this.participant(question.courseId, user);

    const answers = await this.answers
      .createQueryBuilder('a')
      .leftJoin('a.author', 'author')
      .addSelect(['author.id', 'author.userName', 'author.avatar'])
      .where('a.questionId = :id', { id })
      .orderBy('a.createdAt', 'ASC')
      .getMany();
    answers.sort(
      (x, y) =>
        Number(y.id === question.acceptedAnswerId) -
        Number(x.id === question.acceptedAnswerId),
    );
    return { ...question, answers };
  }

  async update(id: string, dto: UpdateQuestionDto, user: AuthUser) {
    const question = await this.questions.findOneBy({ id });
    if (!question) throw new NotFoundException('Question not found');
    await this.participant(question.courseId, user);
    if (question.authorId !== user.id)
      throw new ForbiddenException('You can only edit your own questions');
    await this.questions.update(id, {
      ...(dto.title !== undefined && { title: dto.title }),
      ...(dto.body !== undefined && { body: dto.body }),
    });
    return this.findOne(id, user);
  }

  /** Author, course instructor or admin. */
  async remove(id: string, user: AuthUser) {
    const question = await this.questions.findOneBy({ id });
    if (!question) throw new NotFoundException('Question not found');
    const access = await this.participant(question.courseId, user);
    if (question.authorId !== user.id && !access.canManage)
      throw new ForbiddenException('You cannot delete this question');
    await this.questions.delete(id);
    return { message: 'Question deleted', id };
  }

  async answer(questionId: string, dto: CreateAnswerDto, user: AuthUser) {
    const question = await this.questions.findOneBy({ id: questionId });
    if (!question) throw new NotFoundException('Question not found');
    const access = await this.participant(question.courseId, user);

    const answer = await this.answers.save(
      this.answers.create({
        questionId,
        authorId: user.id,
        body: dto.body,
        isInstructor: access.course.teacherId === user.id,
      }),
    );
    await this.questions.increment({ id: questionId }, 'answersCount', 1);
    await this.events.emitAsync(Events.ANSWER_POSTED, {
      questionId,
      questionTitle: question.title,
      questionAuthorId: question.authorId,
      answerAuthorId: user.id,
      courseId: question.courseId,
    } satisfies AnswerPostedEvent);
    return answer;
  }

  /** Its author fixes an answer. */
  async updateAnswer(answerId: string, dto: CreateAnswerDto, user: AuthUser) {
    const answer = await this.answers.findOne({
      where: { id: answerId },
      relations: { question: true },
    });
    if (!answer) throw new NotFoundException('Answer not found');
    await this.participant(answer.question.courseId, user);
    if (answer.authorId !== user.id) {
      throw new ForbiddenException('You can only edit your own answers');
    }
    await this.answers.update(answerId, { body: dto.body });
    return this.answers
      .createQueryBuilder('a')
      .leftJoin('a.author', 'author')
      .addSelect(['author.id', 'author.userName', 'author.avatar'])
      .where('a.id = :answerId', { answerId })
      .getOneOrFail();
  }

  /** Author, course instructor or admin. */
  async removeAnswer(answerId: string, user: AuthUser) {
    const answer = await this.answers.findOne({
      where: { id: answerId },
      relations: { question: true },
    });
    if (!answer) throw new NotFoundException('Answer not found');
    const access = await this.participant(answer.question.courseId, user);
    if (answer.authorId !== user.id && !access.canManage)
      throw new ForbiddenException('You cannot delete this answer');

    await this.answers.delete(answerId);
    await this.questions.decrement(
      { id: answer.questionId },
      'answersCount',
      1,
    );
    if (answer.question.acceptedAnswerId === answerId) {
      await this.questions.update(answer.questionId, {
        acceptedAnswerId: null,
        isResolved: false,
      });
    }
    return { message: 'Answer deleted', id: answerId };
  }

  /** The question's author or the instructor marks the answer that solved it. */
  async accept(answerId: string, user: AuthUser) {
    const answer = await this.answers.findOne({
      where: { id: answerId },
      relations: { question: true },
    });
    if (!answer) throw new NotFoundException('Answer not found');
    const access = await this.participant(answer.question.courseId, user);
    if (answer.question.authorId !== user.id && !access.canManage)
      throw new ForbiddenException(
        'Only the author of the question or the instructor can accept an answer',
      );
    await this.questions.update(answer.questionId, {
      acceptedAnswerId: answerId,
      isResolved: true,
    });
    return this.findOne(answer.questionId, user);
  }

  /** Enrolled student, course instructor or admin; everyone else gets 403. */
  private async participant(
    courseId: string,
    user: AuthUser,
  ): Promise<CourseAccess> {
    const access = await this.access.resolve(courseId, user);
    if (!access.hasFullAccess && !isAdmin(user)) {
      throw new ForbiddenException(
        'Enroll in this course to join the discussion',
      );
    }
    return access;
  }
}
