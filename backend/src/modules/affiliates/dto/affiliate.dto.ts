import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { PaginationQueryDto } from 'src/common/pagination';

const upper = () =>
  Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  );

export const AFFILIATE_CODE = /^[A-Z0-9]{4,20}$/;

export class JoinAffiliateDto {
  /** Your code, 4-20 letters or digits (stored uppercase); default: a random one */
  @IsOptional()
  @upper()
  @Matches(AFFILIATE_CODE, {
    message: 'code must be 4-20 letters or digits',
  })
  code?: string;
}

export class TrackClickDto {
  @upper()
  @Matches(AFFILIATE_CODE, { message: 'Invalid referral code' })
  code: string;

  /** The course the link pointed to */
  @IsOptional()
  @IsUUID()
  courseId?: string;
}

export class UpdateAffiliateDto {
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  /** Commission for this affiliate (0-90); null = the platform default */
  @IsOptional()
  @ValidateIf((o: UpdateAffiliateDto) => o.commissionPercent !== null)
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(90)
  commissionPercent?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class ListAffiliatesQuery extends PaginationQueryDto {
  /** Code or user name contains */
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}
