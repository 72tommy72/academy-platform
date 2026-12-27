import { Module } from '@nestjs/common';
import { EnrollmentModule } from '../enrollments/enrollment.module';
import { AnalyticsController } from './analytics.controller';
import { AnalyticsService } from './analytics.service';

@Module({
  imports: [EnrollmentModule],
  controllers: [AnalyticsController],
  providers: [AnalyticsService],
})
export class AnalyticsModule {}
