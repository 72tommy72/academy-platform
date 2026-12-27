import { OmitType, PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsBoolean,
  IsArray,
  IsEnum,
  IsISO4217CurrencyCode,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { PaginationQueryDto } from 'src/common/pagination';
import { Trim, ToBoolean } from 'src/common/validation/transformers';
import {
  CourseLevel,
  CourseSort,
  CourseStatus,
  PriceFilter,
} from '../course.enums';

const trimList = () =>
  Transform(({ value }) =>
    Array.isArray(value)
      ? value
          .map((v) => (typeof v === 'string' ? v.trim() : v))
          .filter((v) => v !== '')
      : value,
  );

export class CreateCourseDto {
  @Trim()
  @IsString()
  @Length(3, 200)
  title: string;

  /** One-line pitch shown on course cards */
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(300)
  subtitle?: string;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(20_000)
  description?: string;

  /** HTTPS image URL (use POST /uploads to get one). Send null to clear */
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsUrl({ protocols: ['https'], require_protocol: true })
  thumbnail?: string | null;

  @IsUUID()
  categoryId: string;

  @IsOptional()
  @IsEnum(CourseLevel)
  level?: CourseLevel;

  /** ISO 639-1 code, e.g. "ar" or "en" */
  @IsOptional()
  @Matches(/^[a-z]{2}$/, { message: 'language must be a 2-letter code' })
  language?: string;

  /** 0 for a free course */
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(1_000_000)
  price?: number;

  /** The usual price, shown struck through: must be higher than `price` (null: no sale) */
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(1_000_000)
  compareAtPrice?: number | null;

  @IsOptional()
  @IsISO4217CurrencyCode()
  currency?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @trimList()
  @IsString({ each: true })
  @MaxLength(300, { each: true })
  requirements?: string[];

  /** "What you'll learn" bullet points */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @trimList()
  @IsString({ each: true })
  @MaxLength(300, { each: true })
  outcomes?: string[];

  /** Subscribers can enroll for free (you get a share of subscription revenue) */
  @IsOptional()
  @IsBoolean()
  includedInSubscription?: boolean;

  /** Admin only: create / reassign the course for another instructor */
  @IsOptional()
  @IsUUID()
  teacherId?: string;
}

export class UpdateCourseDto extends PartialType(CreateCourseDto) {
  /**
   * A free-preview video lesson of this course, played as its promo video on
   * the course page (null: none)
   */
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsUUID()
  promoLessonId?: string | null;
}

export class RelatedCoursesQuery {
  /** How many (default 8, at most 20) */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(20)
  limit?: number;
}

export class RejectCourseDto {
  /** Shown to the instructor */
  @Trim()
  @IsString()
  @Length(5, 2000)
  reason: string;
}

export class ListCoursesQuery extends PaginationQueryDto {
  /** Full-text search in title, subtitle and description (prefix matching, Arabic-aware) */
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @IsOptional()
  @IsUUID()
  teacherId?: string;

  @IsOptional()
  @IsEnum(CourseLevel)
  level?: CourseLevel;

  @IsOptional()
  @Matches(/^[a-z]{2}$/)
  language?: string;

  @IsOptional()
  @IsEnum(PriceFilter)
  price?: PriceFilter;

  /** Only courses included in the subscription */
  @IsOptional()
  @ToBoolean()
  @IsBoolean()
  includedInSubscription?: boolean;

  /** Minimum average rating (e.g. 4) */
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(5)
  minRating?: number;

  /** Defaults to `relevance` when searching, `newest` otherwise */
  @IsOptional()
  @IsEnum(CourseSort)
  sort?: CourseSort;

  /** Admin only (defaults to published). Ignored for everyone else. */
  @IsOptional()
  @IsEnum(CourseStatus)
  status?: CourseStatus;
}

export class ListMyCoursesQuery extends OmitType(ListCoursesQuery, [
  'teacherId',
] as const) {}
