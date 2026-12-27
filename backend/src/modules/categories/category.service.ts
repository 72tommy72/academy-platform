import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ILike, Not, Repository } from 'typeorm';
import { AuthUser } from 'src/common/decorators/auth.decorators';
import { isAdmin } from 'src/common/ownership';
import { escapeLike } from 'src/common/pagination';
import { CourseStatus } from '../courses/course.enums';
import { CacheService } from 'src/infra/cache/cache.service';
import { Category } from './entities/category.entity';
import { CreateCategoryDto, UpdateCategoryDto } from './dto/category.dto';

@Injectable()
export class CategoryService {
  constructor(
    @InjectRepository(Category)
    private readonly categories: Repository<Category>,
    private readonly cache: CacheService,
  ) {}

  async create(dto: CreateCategoryDto) {
    await this.ensureUniqueName(dto.name);
    const created = await this.categories.save(
      this.categories.create({
        ...dto,
        nameAr: dto.nameAr?.trim() ? dto.nameAr.trim() : null,
      }),
    );
    await this.forget();
    return created;
  }

  /** A category label is cached with the catalog and the category list. */
  private async forget() {
    await Promise.all([
      this.cache.invalidate('categories'),
      this.cache.invalidate('catalog'),
    ]);
  }

  /**
   * Every category with its number of published courses; admins also get
   * `totalCoursesCount` (drafts, reviews... included, deleted ones excluded).
   */
  findAll(viewer?: AuthUser) {
    const admin = !!viewer && isAdmin(viewer);
    return this.cache.wrap(
      'categories',
      admin ? 'all:admin' : 'all',
      async () => {
        const [categories, counts] = await Promise.all([
          this.categories.find({ order: { name: 'ASC' } }),
          this.categories.query<
            { categoryId: string; published: number; total: number }[]
          >(
            `SELECT "categoryId",
                    COUNT(*) FILTER (WHERE status = $1)::int AS published,
                    COUNT(*)::int AS total
               FROM courses
              WHERE "categoryId" IS NOT NULL AND "deletedAt" IS NULL
              GROUP BY "categoryId"`,
            [CourseStatus.PUBLISHED],
          ),
        ]);
        const byId = new Map(counts.map((c) => [c.categoryId, c]));
        return categories.map((category) => ({
          ...category,
          coursesCount: byId.get(category.id)?.published ?? 0,
          ...(admin && {
            totalCoursesCount: byId.get(category.id)?.total ?? 0,
          }),
        }));
      },
      3600,
    );
  }

  async findOne(id: string) {
    const category = await this.categories.findOne({ where: { id } });
    if (!category) throw new NotFoundException('Category not found');
    return category;
  }

  async update(id: string, dto: UpdateCategoryDto) {
    const category = await this.findOne(id);
    if (dto.name) await this.ensureUniqueName(dto.name, id);
    Object.assign(category, dto);
    if (dto.nameAr !== undefined) {
      category.nameAr = dto.nameAr.trim() ? dto.nameAr.trim() : null;
    }
    const saved = await this.categories.save(category);
    await this.forget();
    return saved;
  }

  async delete(id: string) {
    await this.findOne(id);
    await this.categories.delete(id); // courses keep existing with categoryId = NULL
    await this.forget();
    return { message: 'Category deleted successfully', id };
  }

  /** Case-insensitive uniqueness ("Web" and "web" are the same category). */
  private async ensureUniqueName(name: string, excludeId?: string) {
    const exists = await this.categories.exists({
      where: {
        name: ILike(escapeLike(name)),
        ...(excludeId && { id: Not(excludeId) }),
      },
    });
    if (exists)
      throw new ConflictException('Category with this name already exists');
  }
}
