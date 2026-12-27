import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { randomBytes } from 'crypto';
import { DataSource, In, Repository } from 'typeorm';
import { AuthUser } from 'src/common/decorators/auth.decorators';
import { assertOwnerOrAdmin, isAdmin } from 'src/common/ownership';
import { paginate, toSkipTake } from 'src/common/pagination';
import { proRata } from 'src/common/money';
import { toSlug } from 'src/common/slug';
import { userSummary } from '../uploads/image-urls';
import { CourseStatus } from '../courses/course.enums';
import { Course } from '../courses/entities/course.entity';
import { Enrollment } from '../enrollments/entities/enrollment.entity';
import {
  CreateBundleDto,
  ListBundlesQuery,
  UpdateBundleDto,
} from './dto/bundle.dto';
import { BundleCourse } from './entities/bundle-course.entity';
import { Bundle } from './entities/bundle.entity';

const toMinor = (amount: number) => Math.round(amount * 100);
const fromMinor = (minor: number) => minor / 100;

/** A bundle ready to be priced into an order. */
export interface PurchasableBundle {
  id: string;
  title: string;
  price: number;
  currency: string;
  courses: {
    id: string;
    title: string;
    /** Price when the bundle was saved: the split weights */
    listPrice: number;
    /** Price today (a bundle is never dearer than its courses) */
    price: number;
    teacherId: string | null;
  }[];
}

@Injectable()
export class BundlesService {
  constructor(
    @InjectRepository(Bundle) private readonly bundles: Repository<Bundle>,
    @InjectRepository(Course) private readonly courses: Repository<Course>,
    @InjectRepository(Enrollment)
    private readonly enrollments: Repository<Enrollment>,
    @InjectDataSource() private readonly db: DataSource,
  ) {}

  // ---------------------------------------------------------------------------
  // Authoring
  // ---------------------------------------------------------------------------

  async create(dto: CreateBundleDto, user: AuthUser) {
    const courses = await this.validCourses(dto.courseIds, user);
    this.assertPrice(dto.price, courses);
    const saved = await this.bundles.save(
      this.bundles.create({
        title: dto.title,
        slug: await this.uniqueSlug(dto.title),
        description: dto.description ?? null,
        price: dto.price,
        currency: courses[0].currency,
        ownerId: user.id,
        isPublished: dto.isPublished ?? false,
        courses: courses.map(
          (course, position) =>
            ({
              courseId: course.id,
              position,
              listPrice: course.price,
            }) as BundleCourse,
        ),
      }),
    );
    return this.findManaged(saved.id, user);
  }

  async update(id: string, dto: UpdateBundleDto, user: AuthUser) {
    const bundle = await this.managed(id, user);
    const courseIds = dto.courseIds ?? bundle.courses.map((c) => c.courseId);
    const price = dto.price ?? bundle.price;
    const courses = await this.validCourses(courseIds, user, bundle.ownerId);
    this.assertPrice(price, courses);

    await this.db.transaction(async (em) => {
      await em.update(Bundle, id, {
        ...(dto.title !== undefined && { title: dto.title }),
        ...(dto.description !== undefined && {
          description: dto.description || null,
        }),
        ...(dto.isPublished !== undefined && { isPublished: dto.isPublished }),
        price,
        currency: courses[0].currency,
      });
      // Changing the courses or the price takes today's course prices as
      // the new split weights; other edits keep the agreed ones.
      if (dto.courseIds || dto.price !== undefined) {
        await em.delete(BundleCourse, { bundleId: id });
        await em.insert(
          BundleCourse,
          courses.map((course, position) => ({
            bundleId: id,
            courseId: course.id,
            position,
            listPrice: course.price,
          })),
        );
      }
    });
    return this.findManaged(id, user);
  }

  async remove(id: string, user: AuthUser) {
    await this.managed(id, user);
    // Orders keep their items (and the bundle's title); the bundle goes.
    await this.bundles.delete(id);
    return { message: 'Bundle deleted', id };
  }

  /** The creator's bundles (admins: every bundle), published or not. */
  async listManaged(user: AuthUser, query: ListBundlesQuery) {
    const qb = this.baseQuery();
    if (!isAdmin(user)) qb.andWhere('b.ownerId = :owner', { owner: user.id });
    return this.page(qb, query, true);
  }

  async findManaged(id: string, user: AuthUser) {
    const bundle = await this.managed(id, user);
    return this.present(bundle, true);
  }

  // ---------------------------------------------------------------------------
  // Catalog
  // ---------------------------------------------------------------------------

  /** Published bundles whose courses are all on sale. */
  async listPublic(query: ListBundlesQuery) {
    const qb = this.baseQuery().andWhere('b.isPublished = true');
    return this.page(qb, query, false);
  }

  async findPublic(idOrSlug: string, viewer?: AuthUser) {
    const bundle = await this.bundles.findOne({
      where: isUuid(idOrSlug) ? { id: idOrSlug } : { slug: idOrSlug },
      relations: { courses: { course: { teacher: true } } },
      order: { courses: { position: 'ASC' } },
    });
    if (!bundle || !bundle.isPublished || !available(bundle)) {
      throw new NotFoundException('Bundle not found');
    }
    const presented = this.present(bundle, false);
    if (!viewer) return presented;
    const owned = await this.ownedCourseIds(
      viewer.id,
      bundle.courses.map((c) => c.courseId),
    );
    const remaining = bundle.courses.filter(
      (c) => !owned.has(c.courseId) && c.course.teacherId !== viewer.id,
    );
    return {
      ...presented,
      viewer: {
        ownedCourseIds: [...owned],
        /** What this viewer pays: courses they own are left out */
        price: remaining.length
          ? fromMinor(
              proRata(
                toMinor(bundle.price),
                remaining.map((c) => toMinor(c.listPrice)),
                bundle.courses.map((c) => toMinor(c.listPrice)),
              ),
            )
          : 0,
      },
    };
  }

  /** Bundles for a checkout, with their courses; 404 when one can't be bought. */
  async forPurchase(bundleIds: string[]): Promise<PurchasableBundle[]> {
    if (!bundleIds.length) return [];
    const found = await this.bundles.find({
      where: { id: In(bundleIds) },
      relations: { courses: { course: true } },
      order: { courses: { position: 'ASC' } },
    });
    const byId = new Map(found.map((b) => [b.id, b]));
    return bundleIds.map((id) => {
      const bundle = byId.get(id);
      if (!bundle || !bundle.isPublished || !available(bundle)) {
        throw new NotFoundException('Bundle not found');
      }
      return {
        id: bundle.id,
        title: bundle.title,
        price: bundle.price,
        currency: bundle.currency,
        courses: bundle.courses.map((c) => ({
          id: c.course.id,
          title: c.course.title,
          listPrice: c.listPrice,
          price: c.course.price,
          teacherId: c.course.teacherId,
        })),
      };
    });
  }

  // ---------------------------------------------------------------------------

  private baseQuery() {
    return this.bundles
      .createQueryBuilder('b')
      .leftJoinAndSelect('b.courses', 'bc')
      .leftJoinAndSelect('bc.course', 'course')
      .orderBy('b.createdAt', 'DESC')
      .addOrderBy('bc.position', 'ASC');
  }

  private async page(
    qb: ReturnType<BundlesService['baseQuery']>,
    query: ListBundlesQuery,
    managed: boolean,
  ) {
    if (query.courseId) {
      qb.andWhere(
        'b.id IN (SELECT "bundleId" FROM bundle_courses WHERE "courseId" = :courseId)',
        { courseId: query.courseId },
      );
    }
    // Availability depends on the courses: filter in memory (few bundles).
    const all = (await qb.getMany()).filter((b) => managed || available(b));
    const { skip, take } = toSkipTake(query);
    return paginate(
      all.slice(skip, skip + take).map((b) => this.present(b, managed)),
      all.length,
      query,
    );
  }

  private present(bundle: Bundle, managed: boolean) {
    const courses = bundle.courses
      .filter((c) => c.course)
      .sort((a, b) => a.position - b.position)
      .map((c) => ({
        id: c.course.id,
        title: c.course.title,
        slug: c.course.slug,
        subtitle: c.course.subtitle,
        thumbnail: c.course.thumbnail,
        price: c.course.price,
        ratingAverage: c.course.ratingAverage,
        studentsCount: c.course.studentsCount,
        lessonsCount: c.course.lessonsCount,
        teacher: c.course.teacher ? userSummary(c.course.teacher) : undefined,
        ...(managed && { status: c.course.status }),
      }));
    const listMinor = courses.reduce((s, c) => s + toMinor(c.price), 0);
    const priceMinor = toMinor(bundle.price);
    return {
      id: bundle.id,
      title: bundle.title,
      slug: bundle.slug,
      description: bundle.description,
      price: bundle.price,
      currency: bundle.currency,
      listPrice: fromMinor(listMinor),
      savings: fromMinor(Math.max(listMinor - priceMinor, 0)),
      savingsPercent: listMinor
        ? Math.round(((listMinor - priceMinor) / listMinor) * 100)
        : 0,
      courses,
      ...(managed && {
        ownerId: bundle.ownerId,
        isPublished: bundle.isPublished,
        available: available(bundle),
        createdAt: bundle.createdAt,
        updatedAt: bundle.updatedAt,
      }),
    };
  }

  private async managed(id: string, user: AuthUser) {
    const bundle = await this.bundles.findOne({
      where: { id },
      relations: { courses: { course: { teacher: true } } },
    });
    if (!bundle) throw new NotFoundException('Bundle not found');
    assertOwnerOrAdmin(
      user,
      bundle.ownerId,
      'You can only manage your own bundles',
    );
    return bundle;
  }

  /** Courses of a bundle: they exist, share a currency and belong to the owner. */
  private async validCourses(
    courseIds: string[],
    user: AuthUser,
    ownerId: string | null = user.id,
  ) {
    const courses = await this.courses.find({
      where: { id: In(courseIds) },
      select: {
        id: true,
        title: true,
        price: true,
        currency: true,
        teacherId: true,
      },
    });
    const byId = new Map(courses.map((c) => [c.id, c]));
    const ordered = courseIds.map((id) => {
      const course = byId.get(id);
      if (!course) throw new NotFoundException(`Course ${id} not found`);
      return course;
    });
    // Instructors bundle their own courses; admins any course.
    const owner = isAdmin(user) ? null : (ownerId ?? user.id);
    if (owner && ordered.some((c) => c.teacherId !== owner)) {
      throw new BadRequestException(
        'A bundle can only contain your own courses',
      );
    }
    if (new Set(ordered.map((c) => c.currency)).size > 1) {
      throw new BadRequestException(
        'All courses in a bundle must use the same currency',
      );
    }
    if (ordered.some((c) => c.price <= 0)) {
      throw new BadRequestException('Free courses cannot be in a bundle');
    }
    return ordered;
  }

  private assertPrice(
    price: number,
    courses: Pick<Course, 'price' | 'currency'>[],
  ) {
    const total = courses.reduce((s, c) => s + toMinor(c.price), 0);
    if (toMinor(price) >= total) {
      throw new BadRequestException(
        `The bundle price must be lower than the courses' total (${fromMinor(total)} ${courses[0].currency})`,
      );
    }
  }

  private async ownedCourseIds(userId: string, courseIds: string[]) {
    if (!courseIds.length) return new Set<string>();
    const rows = await this.enrollments.find({
      where: {
        studentId: userId,
        courseId: In(courseIds),
        viaSubscription: false,
      },
      select: { courseId: true },
    });
    return new Set(rows.map((r) => r.courseId));
  }

  private async uniqueSlug(title: string) {
    const base = toSlug(title) || 'bundle';
    for (let attempt = 0; attempt < 5; attempt++) {
      const slug = `${base}-${randomBytes(3).toString('hex')}`;
      if (!(await this.bundles.exists({ where: { slug } }))) return slug;
    }
    return `${base}-${randomBytes(8).toString('hex')}`;
  }
}

/**
 * Can be sold: every course still exists (not deleted), is published, is in
 * the bundle's currency, and the bundle is still cheaper than its courses
 * (instructors may change prices after bundling).
 */
function available(bundle: Bundle) {
  return (
    bundle.courses.length >= 2 &&
    bundle.courses.every(
      (c) =>
        c.course &&
        c.course.status === CourseStatus.PUBLISHED &&
        c.course.currency === bundle.currency &&
        c.course.price > 0,
    ) &&
    toMinor(bundle.price) <
      bundle.courses.reduce((s, c) => s + toMinor(c.course.price), 0)
  );
}

const isUuid = (value: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
