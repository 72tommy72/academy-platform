import { PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsDate,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Length,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { LOCALES } from 'src/common/i18n/locale';
import { Trim } from 'src/common/validation/transformers';
import { BannerLink } from '../entities/home-banner.entity';

export class SetFeaturedCoursesDto {
  /** Published courses, in the order to show them (empty: none) */
  @IsArray()
  @ArrayMaxSize(20)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  courseIds: string[];
}

export class CreateBannerDto {
  @Trim()
  @IsString()
  @Length(3, 120)
  title: string;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(200)
  subtitle?: string | null;

  /** https URL of the image (POST /uploads) */
  @IsUrl({ protocols: ['https'], require_protocol: true })
  @MaxLength(500)
  imageUrl: string;

  @IsOptional()
  @IsEnum(BannerLink)
  linkType?: BannerLink;

  /** Course / bundle / category id, or an https URL for linkType url */
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(500)
  linkTarget?: string | null;

  /** Show only to readers of this language (null: everyone) */
  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsIn(LOCALES)
  locale?: string | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1000)
  position?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @Type(() => Date)
  @IsDate()
  startsAt?: Date | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @Type(() => Date)
  @IsDate()
  endsAt?: Date | null;
}

export class UpdateBannerDto extends PartialType(CreateBannerDto) {}
