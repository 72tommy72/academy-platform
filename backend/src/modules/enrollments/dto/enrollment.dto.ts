import { IsIn, IsOptional, IsUUID } from 'class-validator';
import { PaginationQueryDto } from 'src/common/pagination';

export class CreateEnrollmentDto {
  @IsUUID()
  courseId: string;
}

export class ListEnrollmentsQuery extends PaginationQueryDto {
  /** Admin filter */
  @IsOptional()
  @IsUUID()
  courseId?: string;
}

export class ListMyEnrollmentsQuery extends PaginationQueryDto {
  /** The "In progress" / "Completed" tabs */
  @IsOptional()
  @IsIn(['in_progress', 'completed'])
  status?: 'in_progress' | 'completed';
}
