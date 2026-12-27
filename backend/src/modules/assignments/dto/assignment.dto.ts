import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { PaginationQueryDto } from 'src/common/dto/pagination-query.dto';
import { Trim } from 'src/common/validation/transformers';
import { SubmissionStatus } from '../entities/assignment-submission.entity';

/** multipart/form-data: these fields + an optional "file" */
export class SubmitAssignmentDto {
  /** The answer, or notes about the attached work (Markdown) */
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(20_000)
  text?: string;

  /** Link to the work (https): a repository, a shared document... */
  @IsOptional()
  @Trim()
  @IsUrl({ protocols: ['https'], require_protocol: true })
  @MaxLength(1000)
  link?: string;
}

export class ReviewSubmissionDto {
  /** passed (completes the lesson) or needs_revision (the student hands in a new version) */
  @IsIn([SubmissionStatus.PASSED, SubmissionStatus.NEEDS_REVISION])
  status: SubmissionStatus.PASSED | SubmissionStatus.NEEDS_REVISION;

  /** Optional grade, 0-100 */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(100)
  score?: number;

  /** Required when asking for a revision */
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(5000)
  feedback?: string;
}

export class ListSubmissionsQuery extends PaginationQueryDto {
  @IsOptional()
  @IsIn(Object.values(SubmissionStatus))
  status?: SubmissionStatus;

  @IsOptional()
  @IsUUID()
  courseId?: string;

  @IsOptional()
  @IsUUID()
  lessonId?: string;

  /** One student's work (with lessonId: every version they handed in) */
  @IsOptional()
  @IsUUID()
  studentId?: string;
}
