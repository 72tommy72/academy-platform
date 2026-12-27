import { OmitType, PartialType } from '@nestjs/swagger';
import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  Length,
  MaxLength,
  Min,
} from 'class-validator';
import { PaginationQueryDto } from 'src/common/pagination';
import { ToBoolean, Trim } from 'src/common/validation/transformers';

export class CreateReviewDto {
  @IsUUID()
  courseId: string;

  /** Whole stars, 1 to 5 */
  @IsInt()
  @Min(1)
  @Max(5)
  rating: number;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(2000)
  comment?: string;
}

export class UpdateReviewDto extends PartialType(
  OmitType(CreateReviewDto, ['courseId'] as const),
) {}

export class ReplyToReviewDto {
  /** The instructor's public answer (shown under the review) */
  @Trim()
  @IsString()
  @Length(2, 2000)
  body: string;
}

export class ListCourseReviewsQuery extends PaginationQueryDto {
  /** Only reviews the instructor hasn't answered yet */
  @IsOptional()
  @ToBoolean()
  @IsBoolean()
  unreplied?: boolean;
}
