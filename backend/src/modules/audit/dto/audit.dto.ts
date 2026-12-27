import { Type } from 'class-transformer';
import {
  IsDate,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';
import { PaginationQueryDto } from 'src/common/pagination';

export class ListAuditLogsQuery extends PaginationQueryDto {
  /** Exact action ("order.refunded") or a prefix ending with "." ("order.") */
  @IsOptional()
  @IsString()
  @MaxLength(60)
  @Matches(/^[a-z0-9_.]+$/)
  action?: string;

  @IsOptional()
  @IsUUID()
  actorId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  targetType?: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  targetId?: string;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  from?: Date;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  to?: Date;
}
