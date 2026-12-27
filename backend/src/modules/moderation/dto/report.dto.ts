import {
  IsEnum,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { PaginationQueryDto } from 'src/common/pagination';
import { Trim } from 'src/common/validation/transformers';
import {
  ModerationAction,
  ReportReason,
  ReportStatus,
  ReportTarget,
} from '../moderation.enums';

export class CreateReportDto {
  @IsEnum(ReportTarget)
  targetType: ReportTarget;

  @IsUUID()
  targetId: string;

  @IsEnum(ReportReason)
  reason: ReportReason;

  /** What's wrong, in the reporter's words */
  @IsOptional()
  @IsString()
  @Trim()
  @MaxLength(2000)
  details?: string;
}

export class ListReportsQuery extends PaginationQueryDto {
  @IsOptional()
  @IsEnum(ReportStatus)
  status?: ReportStatus;

  @IsOptional()
  @IsEnum(ReportTarget)
  targetType?: ReportTarget;

  @IsOptional()
  @IsUUID()
  targetId?: string;
}

export class ListReportedItemsQuery extends PaginationQueryDto {
  /** Reports in this state (default: open) */
  @IsOptional()
  @IsEnum(ReportStatus)
  status?: ReportStatus;

  @IsOptional()
  @IsEnum(ReportTarget)
  targetType?: ReportTarget;

  /** oldest (default: waiting longest first) or most_reported */
  @IsOptional()
  @IsIn(['oldest', 'most_reported'])
  sort?: 'oldest' | 'most_reported';
}

export class ResolveReportDto {
  @IsEnum(ModerationAction)
  action: ModerationAction;

  /** Kept on the reports; for a suspension it is also the reason emailed to the user */
  @IsOptional()
  @IsString()
  @Trim()
  @MaxLength(1000)
  note?: string;
}
