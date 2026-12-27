import 'dotenv/config';
import { INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import * as bcrypt from 'bcrypt';
import { DataSource } from 'typeorm';
import { AppModule } from '../../app.module';
import { AuthUser } from '../../common/decorators/auth.decorators';
import { Role } from '../../common/enums/role.enum';
import { CategoryService } from '../../modules/categories/category.service';
import { Category } from '../../modules/categories/entities/category.entity';
import { CourseLevel } from '../../modules/courses/course.enums';
import { CourseService } from '../../modules/courses/course.service';
import { EnrollmentService } from '../../modules/enrollments/enrollment.service';
import { CurriculumService } from '../../modules/lessons/curriculum.service';
import { LessonType } from '../../modules/lessons/lesson.enums';
import { LessonService } from '../../modules/lessons/lesson.service';
import { ProgressService } from '../../modules/lessons/progress.service';
import { QuizzesService } from '../../modules/quizzes/quizzes.service';
import { ReviewService } from '../../modules/reviews/review.service';
import { User } from '../../modules/users/entities/user.entity';

/**
 * Demo data for local development and demos: categories, instructors,
 * students, published courses (articles + a quiz, free and paid), enrollments,
 * progress and reviews. Goes through the real services, so stats, events,
 * certificates and notifications behave exactly like in the app.
 *
 *   npm run seed:demo                # refuses to run in production
 *   DEMO_PASSWORD=... npm run seed:demo
 *
 * Idempotent: does nothing if the demo instructor already exists.
 */
const DEMO_DOMAIN = 'demo.lms.local';
const email = (name: string) => `${name}@${DEMO_DOMAIN}`;

// English name (the stable key) plus the Arabic label the Arabic UI shows.
const CATEGORIES: { name: string; nameAr?: string }[] = [
  { name: 'Web Development', nameAr: 'تطوير الويب' },
  { name: 'Data Science', nameAr: 'علم البيانات' },
  { name: 'Design', nameAr: 'التصميم' },
  { name: 'Programming', nameAr: 'البرمجة' },
];

const INSTRUCTORS = [
  {
    userName: 'Sara Hassan',
    key: 'sara',
    bio: 'Backend engineer, 10 years of Node.js and PostgreSQL.',
  },
  {
    userName: 'Omar Adel',
    key: 'omar',
    bio: 'Data analyst and Python trainer.',
  },
];
const STUDENTS = ['mona', 'karim', 'youssef', 'nour', 'ahmed'];

interface DemoCourse {
  teacher: string;
  category: string;
  title: string;
  subtitle: string;
  price: number;
  level: CourseLevel;
  language: string;
  lessons: string[];
}

const COURSES: DemoCourse[] = [
  {
    teacher: 'sara',
    category: 'Web Development',
    title: 'NestJS from zero to production',
    subtitle: 'Modules, validation, auth, TypeORM, testing and deployment',
    price: 0,
    level: CourseLevel.BEGINNER,
    language: 'en',
    lessons: ['Why NestJS', 'Modules and providers', 'Validation with DTOs'],
  },
  {
    teacher: 'sara',
    category: 'Web Development',
    title: 'PostgreSQL performance in practice',
    subtitle: 'Indexes, query plans, transactions and locking',
    price: 499,
    level: CourseLevel.INTERMEDIATE,
    language: 'en',
    lessons: ['Reading EXPLAIN', 'Choosing indexes', 'Transactions and locks'],
  },
  {
    teacher: 'omar',
    category: 'Data Science',
    title: 'Python for data analysis',
    subtitle: 'pandas, cleaning data and your first charts',
    price: 299,
    level: CourseLevel.BEGINNER,
    language: 'en',
    lessons: ['Setting up', 'DataFrames', 'Cleaning messy data'],
  },
  {
    teacher: 'omar',
    category: 'Programming',
    title: 'مقدمة في البرمجة بلغة بايثون',
    subtitle: 'أساسيات البرمجة خطوة بخطوة للمبتدئين',
    price: 0,
    level: CourseLevel.BEGINNER,
    language: 'ar',
    lessons: ['ما هي البرمجة؟', 'المتغيرات والأنواع', 'الشروط والتكرار'],
  },
];

const ARTICLE = (title: string) =>
  `# ${title}\n\nThis is demo content for "${title}". It explains the idea, shows an example and ends with a short exercise so the lesson has something real to read.\n\n` +
  'Practice: write down in your own words what you learned, then try it on a small example.';

async function run() {
  if (
    process.env.NODE_ENV === 'production' &&
    !process.argv.includes('--force')
  ) {
    throw new Error(
      'Refusing to seed demo data in production (add --force if you really mean it)',
    );
  }
  // The demo accounts include an admin: anywhere reachable (production, or a
  // forced run) they must not have a password everyone can read here.
  const reachable =
    process.env.NODE_ENV === 'production' || process.argv.includes('--force');
  if (reachable && (process.env.DEMO_PASSWORD ?? '').length < 12) {
    throw new Error(
      'Set DEMO_PASSWORD (12+ characters) to seed demo accounts in production or with --force',
    );
  }
  const password = process.env.DEMO_PASSWORD || 'Passw0rd!';

  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });
  try {
    await seed(app, password);
  } finally {
    await app.close();
  }
}

async function seed(app: INestApplicationContext, password: string) {
  const db = app.get(DataSource);
  const users = db.getRepository(User);
  if (await users.exists({ where: { email: email('sara') } })) {
    console.log('Demo data already present, nothing to do.');
    return;
  }

  const hash = await bcrypt.hash(
    password,
    Number(process.env.BCRYPT_SALT_ROUNDS ?? 10),
  );
  const createUser = async (
    key: string,
    userName: string,
    role: Role,
    bio: string | null = null,
  ) => {
    const user = await users.save(
      users.create({
        email: email(key),
        userName,
        password: hash,
        role,
        isConfirmed: true,
        bio,
      }),
    );
    return { id: user.id, email: user.email, role } satisfies AuthUser;
  };

  const admin = await createUser('admin', 'Demo Admin', Role.ADMIN);
  const teachers = new Map<string, AuthUser>();
  for (const t of INSTRUCTORS) {
    teachers.set(
      t.key,
      await createUser(t.key, t.userName, Role.INSTRUCTOR, t.bio),
    );
  }
  const students: AuthUser[] = [];
  for (const s of STUDENTS) {
    students.push(
      await createUser(s, s[0].toUpperCase() + s.slice(1), Role.STUDENT),
    );
  }

  // Categories (reuse existing ones with the same name)
  const categoryRepo = db.getRepository(Category);
  const categoryService = app.get(CategoryService);
  const categories = new Map<string, string>();
  for (const category of CATEGORIES) {
    const existing = await categoryRepo.findOne({
      where: { name: category.name },
    });
    if (existing) {
      // Fill in an Arabic name that an earlier seed (or the admin) left empty.
      if (category.nameAr && !existing.nameAr) {
        await categoryRepo.update(existing.id, { nameAr: category.nameAr });
      }
      categories.set(category.name, existing.id);
    } else {
      categories.set(
        category.name,
        (await categoryService.create(category)).id,
      );
    }
  }

  const courseService = app.get(CourseService);
  const curriculum = app.get(CurriculumService);
  const lessonService = app.get(LessonService);
  const quizzes = app.get(QuizzesService);
  const enrollments = app.get(EnrollmentService);
  const progress = app.get(ProgressService);
  const reviews = app.get(ReviewService);

  let courseCount = 0;
  for (const demo of COURSES) {
    const teacher = teachers.get(demo.teacher)!;
    const course = await courseService.create(
      {
        title: demo.title,
        subtitle: demo.subtitle,
        description: `${demo.subtitle}. A complete demo course with articles and a final quiz, made for trying the platform end to end.`,
        categoryId: categories.get(demo.category)!,
        price: demo.price,
        level: demo.level,
        language: demo.language,
        outcomes: [
          'The core ideas',
          'How to apply them',
          'Common mistakes to avoid',
        ],
        requirements: ['A computer and curiosity'],
      } as Parameters<CourseService['create']>[0],
      teacher,
    );
    const section = await curriculum.createSection(
      course.id,
      { title: 'Getting started' },
      teacher,
    );
    const lessonIds: string[] = [];
    for (const [i, title] of demo.lessons.entries()) {
      const lesson = await lessonService.create(
        section.id,
        {
          title,
          type: LessonType.ARTICLE,
          content: ARTICLE(title),
          isFreePreview: i === 0,
        } as Parameters<LessonService['create']>[1],
        teacher,
      );
      lessonIds.push(lesson.id);
    }
    const quiz = await lessonService.create(
      section.id,
      { title: 'Final quiz', type: LessonType.QUIZ } as Parameters<
        LessonService['create']
      >[1],
      teacher,
    );
    await quizzes.setQuiz(
      quiz.id,
      {
        passingScore: 50,
        questions: [
          {
            prompt: 'Did you read every lesson?',
            options: ['Yes', 'No'],
            correct: [0],
            explanation: 'Reading them all is the point!',
          },
          {
            prompt: 'Which of these are good habits?',
            options: ['Practising', 'Skipping exercises', 'Taking notes'],
            correct: [0, 2],
          },
        ],
      },
      teacher,
    );

    await courseService.submitForReview(course.id, teacher);
    await courseService.approve(course.id);
    courseCount++;

    // Free courses: a few students enroll, learn and review
    if (demo.price === 0) {
      for (const [i, student] of students.slice(0, 3).entries()) {
        await enrollments.enroll(student, course.id);
        for (const lessonId of lessonIds.slice(0, i + 1)) {
          await progress.markComplete(lessonId, student, true);
        }
        await reviews.create(student, {
          courseId: course.id,
          rating: 5 - i,
          comment: [
            'Clear and practical, loved it.',
            'Good pace and useful examples.',
            'Nice introduction.',
          ][i],
        });
      }
    }
  }

  console.log(
    [
      `Demo data created: ${CATEGORIES.length} categories, ${INSTRUCTORS.length} instructors, ${STUDENTS.length} students, ${courseCount} published courses.`,
      `Log in with any of: ${email('admin')} (admin), ${email('sara')} (instructor), ${email('mona')} (student)`,
      `Password: ${process.env.DEMO_PASSWORD ? '(DEMO_PASSWORD)' : password}`,
    ].join('\n'),
  );
  void admin;
}

run().catch((error: Error) => {
  console.error(error.message);
  process.exit(1);
});
