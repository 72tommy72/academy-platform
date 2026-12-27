import { OmitType, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDate,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  Length,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { PaginationQueryDto } from 'src/common/dto/pagination-query.dto';
import { ToBoolean, Trim } from 'src/common/validation/transformers';
import { LiveProvider } from '../entities/live-session.entity';

const HTTPS_URL = { protocols: ['https'], require_protocol: true };

export class CreateLiveSessionDto {
  @Trim()
  @IsString()
  @Length(3, 200)
  title: string;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(5000)
  description?: string;

  /** ISO date-time, in the future (within a year) */
  @Type(() => Date)
  @IsDate()
  startsAt: Date;

  /** 15 to 480 minutes */
  @IsInt()
  @Min(15)
  @Max(480)
  durationMinutes: number;

  /**
   * link (paste a Meet / Teams / Zoom link), jitsi (room created
   * automatically) or zoom (meeting created through the Zoom API).
   * Default: zoom when the platform has Zoom keys, otherwise jitsi.
   */
  @IsOptional()
  @IsEnum(LiveProvider)
  provider?: LiveProvider;

  /** The meeting link, https (provider "link" only) */
  @ValidateIf(
    (o: CreateLiveSessionDto) =>
      o.provider === LiveProvider.LINK || o.joinUrl !== undefined,
  )
  @IsUrl(HTTPS_URL)
  @MaxLength(1000)
  joinUrl?: string;
}

export class UpdateLiveSessionDto extends PartialType(
  OmitType(CreateLiveSessionDto, ['joinUrl'] as const),
) {
  /** New meeting link (provider "link") */
  @IsOptional()
  @IsUrl(HTTPS_URL)
  @MaxLength(1000)
  joinUrl?: string;

  /** Link to the recording, shown to participants; empty string removes it */
  @IsOptional()
  @ValidateIf((o: UpdateLiveSessionDto) => o.recordingUrl !== '')
  @IsUrl(HTTPS_URL)
  @MaxLength(1000)
  recordingUrl?: string;
}

export class ListLiveSessionsQuery extends PaginationQueryDto {
  /** upcoming (default: not over yet, soonest first) or past (latest first) */
  @IsOptional()
  @IsIn(['upcoming', 'past'])
  when?: 'upcoming' | 'past';

  /** Calendar view: sessions starting from this date (with `to`; replaces `when`) */
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  from?: Date;

  /** ...and before this date (at most 62 days after `from`) */
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  to?: Date;

  /** GET /live-sessions/mine: include cancelled sessions (shown as "Cancelled") */
  @IsOptional()
  @ToBoolean()
  @IsBoolean()
  includeCancelled?: boolean;
}
