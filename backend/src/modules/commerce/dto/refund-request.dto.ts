import {
  IsBoolean,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  MaxLength,
} from 'class-validator';
import { PaginationQueryDto } from 'src/common/pagination';
import { Trim } from 'src/common/validation/transformers';
import {
  RefundRequestReason,
  RefundRequestStatus,
} from '../entities/refund-request.entity';

export class CreateRefundRequestDto {
  @IsEnum(RefundRequestReason)
  reason: RefundRequestReason;

  /** What went wrong (optional, up to 1,000 characters) */
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(1000)
  details?: string;
}

export class ListRefundRequestsQuery extends PaginationQueryDto {
  @IsOptional()
  @IsEnum(RefundRequestStatus)
  status?: RefundRequestStatus;

  @IsOptional()
  @IsUUID()
  userId?: string;
}

export class ApproveRefundRequestDto {
  /** Shown to the buyer, and kept as the order's refund reason */
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(500)
  note?: string;

  /** The money was returned outside the payment provider: only record it */
  @IsOptional()
  @IsBoolean()
  manual?: boolean;
}

export class RejectRefundRequestDto {
  /** Why (shown to the buyer, and emailed) */
  @Trim()
  @IsString()
  @Length(5, 1000)
  note: string;
}
