import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { AuthUser } from 'src/common/decorators/auth.decorators';
import { CurriculumChangedEvent, Events } from 'src/common/events';
import { assertCanEditCourse } from '../courses/course-permissions';
import { CourseAccessService } from '../enrollments/course-access.service';
import { Lesson } from '../lessons/entities/lesson.entity';
import { LessonType } from '../lessons/lesson.enums';
import { ProgressService } from '../lessons/progress.service';
import { QuizAttempt } from './entities/quiz-attempt.entity';
import { QuizOption, QuizQuestion } from './entities/quiz-question.entity';
import { SetQuizDto, SubmitAttemptDto } from './dto/quiz.dto';

const optionId = (index: number) => String.fromCharCode(97 + index); // a, b, c...
const SECONDS_PER_QUESTION = 60;

@Injectable()
export class QuizzesService {
  constructor(
    @InjectRepository(QuizQuestion)
    private readonly questions: Repository<QuizQuestion>,
    @InjectRepository(QuizAttempt)
    private readonly attempts: Repository<QuizAttempt>,
    @InjectRepository(Lesson) private readonly lessons: Repository<Lesson>,
    private readonly access: CourseAccessService,
    private readonly progress: ProgressService,
    private readonly events: EventEmitter2,
  ) {}

  // ---------------------------------------------------------------------------
  // Authoring (course owner)
  // ---------------------------------------------------------------------------

  /** The full quiz including correct answers — for the course owner. */
  async getForOwner(lessonId: string, user: AuthUser) {
    const lesson = await this.quizLessonForEdit(lessonId, user);
    const questions = await this.questions.find({
      where: { lessonId },
      select: {
        id: true,
        prompt: true,
        options: true,
        correctOptionIds: true,
        multiple: true,
        explanation: true,
        order: true,
      },
      order: { order: 'ASC' },
    });
    return {
      lessonId,
      passingScore: lesson.passingScore,
      // Plain objects so @Exclude on the entity doesn't strip the answers here.
      questions: questions.map((q) => ({ ...q })),
    };
  }

  /** Replaces every question of the quiz at once (simple to drive from a form). */
  async setQuiz(lessonId: string, dto: SetQuizDto, user: AuthUser) {
    const lesson = await this.quizLessonForEdit(lessonId, user);

    for (const [index, q] of dto.questions.entries()) {
      if (q.correct.some((c) => c >= q.options.length)) {
        throw new BadRequestException(
          `Question ${index + 1}: a correct answer points to a missing option`,
        );
      }
    }

    await this.questions.manager.transaction(async (tx) => {
      await tx.delete(QuizQuestion, { lessonId });
      await tx.insert(
        QuizQuestion,
        dto.questions.map((q, order) => ({
          lessonId,
          prompt: q.prompt,
          options: q.options.map(
            (text, i): QuizOption => ({ id: optionId(i), text: text.trim() }),
          ),
          correctOptionIds: q.correct.map(optionId),
          multiple: q.correct.length > 1,
          explanation: q.explanation || null,
          order,
        })),
      );
      await tx.update(Lesson, lessonId, {
        passingScore: dto.passingScore ?? 70,
        durationSeconds: dto.questions.length * SECONDS_PER_QUESTION,
      });
    });

    await this.events.emitAsync(Events.CURRICULUM_CHANGED, {
      courseId: lesson.courseId,
    } satisfies CurriculumChangedEvent);
    return this.getForOwner(lessonId, user);
  }

  // ---------------------------------------------------------------------------
  // Taking the quiz (enrolled students)
  // ---------------------------------------------------------------------------

  async submitAttempt(lessonId: string, dto: SubmitAttemptDto, user: AuthUser) {
    const lesson = await this.lessons.findOne({
      where: { id: lessonId },
      select: { id: true, courseId: true, type: true, passingScore: true },
    });
    if (!lesson || lesson.type !== LessonType.QUIZ) {
      throw new NotFoundException('Quiz not found');
    }
    const access = await this.access.resolve(lesson.courseId, user);
    if (!access.enrollment) {
      throw new ForbiddenException('Enroll in this course to take the quiz');
    }

    const questions = await this.questions.find({
      where: { lessonId },
      select: {
        id: true,
        correctOptionIds: true,
        explanation: true,
        order: true,
      },
      order: { order: 'ASC' },
    });
    if (!questions.length)
      throw new BadRequestException('This quiz has no questions yet');

    const known = new Set(questions.map((q) => q.id));
    const unknown = dto.answers.find((a) => !known.has(a.questionId));
    if (unknown) {
      throw new BadRequestException(`Unknown question ${unknown.questionId}`);
    }
    const chosen = new Map(dto.answers.map((a) => [a.questionId, a.optionIds]));

    // A question counts only if the chosen set equals the correct set exactly.
    const graded = questions.map((q) => {
      const picked = new Set(chosen.get(q.id) ?? []);
      return {
        question: q,
        correct:
          picked.size === q.correctOptionIds.length &&
          q.correctOptionIds.every((id) => picked.has(id)),
      };
    });

    const correctCount = graded.filter((g) => g.correct).length;
    const score = Math.round((correctCount * 100) / questions.length);
    const passed = score >= (lesson.passingScore ?? 70);

    // Correct answers and explanations are only revealed once the quiz is
    // passed — otherwise an empty attempt would hand out the answer key.
    const results = graded.map(({ question, correct }) => ({
      questionId: question.id,
      correct,
      ...(passed && {
        correctOptionIds: question.correctOptionIds,
        explanation: question.explanation,
      }),
    }));

    const attempt = await this.attempts.save(
      this.attempts.create({
        lessonId,
        studentId: user.id,
        courseId: lesson.courseId,
        answers: dto.answers,
        score,
        correctCount,
        questionsCount: questions.length,
        passed,
      }),
    );

    // Passing the quiz completes the lesson.
    const courseProgress = passed
      ? await this.progress.markComplete(lessonId, user, true, {
          viaPassedQuiz: true,
        })
      : null;

    return {
      attemptId: attempt.id,
      score,
      passed,
      passingScore: lesson.passingScore ?? 70,
      correctCount,
      questionsCount: questions.length,
      results,
      courseProgress,
    };
  }

  async myAttempts(lessonId: string, user: AuthUser) {
    return this.attempts.find({
      where: { lessonId, studentId: user.id },
      select: {
        id: true,
        score: true,
        passed: true,
        correctCount: true,
        questionsCount: true,
        createdAt: true,
      },
      order: { createdAt: 'DESC' },
    });
  }

  // ---------------------------------------------------------------------------

  private async quizLessonForEdit(lessonId: string, user: AuthUser) {
    const lesson = await this.lessons.findOne({
      where: { id: lessonId },
      relations: { course: true },
    });
    if (!lesson) throw new NotFoundException('Lesson not found');
    assertCanEditCourse(lesson.course, user);
    if (lesson.type !== LessonType.QUIZ) {
      throw new BadRequestException('This lesson is not a quiz');
    }
    return lesson;
  }
}
