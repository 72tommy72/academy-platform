import { PartialType } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  MaxLength,
  Min,
} from 'class-validator';
import { PaginationQueryDto } from 'src/common/pagination';
import { Trim } from 'src/common/validation/transformers';

export class CreateBundleDto {
  @Trim()
  @IsString()
  @Length(3, 200)
  title: string;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(5000)
  description?: string;

  /** Must be lower than the courses' total; the currency is the courses' */
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  price: number;

  /** 2-20 courses with the same currency (instructors: their own courses) */
  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(20)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  courseIds: string[];

  @IsOptional()
  @IsBoolean()
  isPublished?: boolean;
}

export class UpdateBundleDto extends PartialType(CreateBundleDto) {}

export class ListBundlesQuery extends PaginationQueryDto {
  /** Bundles containing this course */
  @IsOptional()
  @IsUUID()
  courseId?: string;
}
