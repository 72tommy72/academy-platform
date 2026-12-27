import { IsBoolean, IsOptional, IsUUID } from 'class-validator';
import { ToBoolean } from 'src/common/validation/transformers';

export class AnalyticsQuery {
  /** Recompute now instead of using the figures of the last 5 minutes */
  @IsOptional()
  @ToBoolean()
  @IsBoolean()
  refresh?: boolean;
}

export class OverviewQuery extends AnalyticsQuery {
  /** [Admin] Another instructor's courses */
  @IsOptional()
  @IsUUID()
  instructorId?: string;
}
