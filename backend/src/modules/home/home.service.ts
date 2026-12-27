import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { isUUID } from 'class-validator';
import { DataSource, Repository } from 'typeorm';
import { Locale } from 'src/common/i18n/locale';
import { CacheService } from 'src/infra/cache/cache.service';
import { Bundle } from '../bundles/entities/bundle.entity';
import { CategoryService } from '../categories/category.service';
import { Category } from '../categories/entities/category.entity';
import { CourseSort, CourseStatus } from '../courses/course.enums';
import { CourseService } from '../courses/course.service';
import { ListCoursesQuery } from '../courses/dto/course.dto';
import { Course } from '../courses/entities/course.entity';
import {
  CreateBannerDto,
  SetFeaturedCoursesDto,
  UpdateBannerDto,
} from './dto/home.dto';
import { FeaturedCourse } from './entities/featured-course.entity';
import { BannerLink, HomeBanner } from './entities/home-banner.entity';

const ROW = 10;

/**
 * The home screen in one call — banners and featured courses chosen by the
 * admins, then popular, new and top-rated courses and the categories — and
 * the admin side of it. The same for everyone (per language): cached.
 */
@Injectable()
export class HomeService {
  constructor(
    @InjectRepository(HomeBanner)
    private readonly banners: Repository<HomeBanner>,
    @InjectRepository(FeaturedCourse)
    private readonly featured: Repository<FeaturedCourse>,
    @InjectRepository(Course) private readonly courses: Repository<Course>,
    @InjectRepository(Bundle) private readonly bundles: Repository<Bundle>,
    @InjectRepository(Category)
    private readonly categories: Repository<Category>,
    @InjectDataSource() private readonly db: DataSource,
    private readonly courseService: CourseService,
    private readonly categoryService: CategoryService,
    private readonly cache: CacheService,
  ) {}

  home(locale: Locale) {
    return this.cache.wrap('catalog', `home:${locale}`, () =>
      this.build(locale),
    );
  }

  private async build(locale: Locale) {
    const list = (sort: CourseSort) =>
      this.courseService
        .findAll(Object.assign(new ListCoursesQuery(), { sort, limit: ROW }))
        .then((page) => page.data);
    const [banners, featuredIds, popular, newest, topRated, categories] =
      await Promise.all([
        this.banners
          .createQueryBuilder('b')
          .where('b.isActive = true')
          .andWhere('(b.startsAt IS NULL OR b.startsAt <= now())')
          .andWhere('(b.endsAt IS NULL OR b.endsAt > now())')
          .andWhere('(b.locale IS NULL OR b.locale = :locale)', { locale })
          .orderBy('b.position', 'ASC')
          .addOrderBy('b.createdAt', 'ASC')
          .limit(ROW)
          .getMany(),
        this.featured.find({ order: { position: 'ASC' } }),
        list(CourseSort.POPULAR),
        list(CourseSort.NEWEST),
        list(CourseSort.RATING),
        this.categoryService.findAll(),
      ]);
    return {
      banners: banners.map((b) => ({
        id: b.id,
        title: b.title,
        subtitle: b.subtitle,
        imageUrl: b.imageUrl,
        linkType: b.linkType,
        linkTarget: b.linkTarget,
      })),
      featured: await this.courseService.cards(
        featuredIds.map((f) => f.courseId),
      ),
      popular,
      newest,
      topRated,
      categories: categories
        .filter((c) => c.coursesCount > 0)
        .sort((a, b) => b.coursesCount - a.coursesCount)
        .slice(0, 12),
    };
  }

  // ---------------------------------------------------------------------------
  // Admin
  // ---------------------------------------------------------------------------

  /** Everything the admin home editor shows: every banner and the featured list. */
  async forAdmin() {
    const [banners, featured] = await Promise.all([
      this.banners.find({ order: { position: 'ASC', createdAt: 'ASC' } }),
      this.featured.find({ order: { position: 'ASC' } }),
    ]);
    const cards = await this.courseService.cards(
      featured.map((f) => f.courseId),
    );
    const live = new Set(cards.map((c) => c.id));
    return {
      banners,
      featured: featured.map((f) => ({
        courseId: f.courseId,
        position: f.position,
        /** Unpublished since it was chosen: not shown */
        shown: live.has(f.courseId),
        course: cards.find((c) => c.id === f.courseId) ?? null,
      })),
    };
  }

  /** Replaces the featured list (published courses, in this order). */
  async setFeatured(dto: SetFeaturedCoursesDto) {
    if (dto.courseIds.length) {
      const found = await this.courses.find({
        where: dto.courseIds.map((id) => ({
          id,
          status: CourseStatus.PUBLISHED,
        })),
        select: { id: true },
      });
      const ok = new Set(found.map((c) => c.id));
      const missing = dto.courseIds.find((id) => !ok.has(id));
      if (missing) {
        throw new BadRequestException(
          `Course ${missing} is not published: only published courses can be featured`,
        );
      }
    }
    await this.db.transaction(async (em) => {
      // One replacement at a time (two admins saving at once)
      await em.query(
        "SELECT pg_advisory_xact_lock(hashtext('featured-courses'))",
      );
      await em.createQueryBuilder().delete().from(FeaturedCourse).execute();
      if (dto.courseIds.length) {
        await em.insert(
          FeaturedCourse,
          dto.courseIds.map((courseId, position) => ({ courseId, position })),
        );
      }
    });
    await this.cache.invalidate('catalog');
    return this.forAdmin();
  }

  async createBanner(dto: CreateBannerDto) {
    const linkType = dto.linkType ?? BannerLink.NONE;
    const linkTarget = await this.checkLink(linkType, dto.linkTarget ?? null);
    this.checkWindow(dto.startsAt ?? null, dto.endsAt ?? null);
    const saved = await this.banners.save(
      this.banners.create({
        title: dto.title,
        subtitle: dto.subtitle || null,
        imageUrl: dto.imageUrl,
        linkType,
        linkTarget,
        locale: dto.locale ?? null,
        position: dto.position ?? 0,
        isActive: dto.isActive ?? true,
        startsAt: dto.startsAt ?? null,
        endsAt: dto.endsAt ?? null,
      }),
    );
    await this.cache.invalidate('catalog');
    return saved;
  }

  async updateBanner(id: string, dto: UpdateBannerDto) {
    const banner = await this.banners.findOne({ where: { id } });
    if (!banner) throw new NotFoundException('Banner not found');
    const linkType = dto.linkType ?? banner.linkType;
    const linkTarget =
      dto.linkType !== undefined || dto.linkTarget !== undefined
        ? await this.checkLink(
            linkType,
            dto.linkTarget !== undefined
              ? dto.linkTarget
              : dto.linkType !== undefined
                ? null
                : banner.linkTarget,
          )
        : banner.linkTarget;
    const startsAt =
      dto.startsAt !== undefined ? dto.startsAt : banner.startsAt;
    const endsAt = dto.endsAt !== undefined ? dto.endsAt : banner.endsAt;
    this.checkWindow(startsAt, endsAt);
    await this.banners.update(id, {
      ...(dto.title !== undefined && { title: dto.title }),
      ...(dto.subtitle !== undefined && { subtitle: dto.subtitle || null }),
      ...(dto.imageUrl !== undefined && { imageUrl: dto.imageUrl }),
      linkType,
      linkTarget,
      ...(dto.locale !== undefined && { locale: dto.locale }),
      ...(dto.position !== undefined && { position: dto.position }),
      ...(dto.isActive !== undefined && { isActive: dto.isActive }),
      startsAt,
      endsAt,
    });
    await this.cache.invalidate('catalog');
    return this.banners.findOneOrFail({ where: { id } });
  }

  async removeBanner(id: string) {
    const result = await this.banners.delete(id);
    if (!result.affected) throw new NotFoundException('Banner not found');
    await this.cache.invalidate('catalog');
    return { message: 'Banner deleted', id };
  }

  /** A banner links somewhere that exists (checked once, when saved). */
  private async checkLink(type: BannerLink, target: string | null) {
    const needsId = [
      BannerLink.COURSE,
      BannerLink.BUNDLE,
      BannerLink.CATEGORY,
    ].includes(type);
    if (type === BannerLink.NONE || type === BannerLink.SUBSCRIPTION) {
      return null;
    }
    if (type === BannerLink.URL) {
      if (!target || !/^https:\/\/[^\s]+$/.test(target)) {
        throw new BadRequestException(
          'A link of type "url" needs an https address in linkTarget',
        );
      }
      return target;
    }
    if (needsId && (!target || !isUUID(target))) {
      throw new BadRequestException(
        `A ${type} link needs its id in linkTarget`,
      );
    }
    const id = target as string;
    const exists =
      type === BannerLink.COURSE
        ? await this.courses.exists({
            where: { id, status: CourseStatus.PUBLISHED },
          })
        : type === BannerLink.BUNDLE
          ? await this.bundles.exists({ where: { id, isPublished: true } })
          : await this.categories.exists({ where: { id } });
    if (!exists) {
      throw new BadRequestException(
        `The linked ${type} was not found (or isn't published)`,
      );
    }
    return id;
  }

  private checkWindow(startsAt: Date | null, endsAt: Date | null) {
    if (startsAt && endsAt && endsAt <= startsAt) {
      throw new BadRequestException('endsAt must be after startsAt');
    }
  }
}
