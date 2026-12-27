import { Module } from '@nestjs/common';
import { PayoutsModule } from '../payouts/payouts.module';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';

@Module({
  imports: [PayoutsModule],
  controllers: [DashboardController],
  providers: [DashboardService],
})
export class DashboardModule {}
