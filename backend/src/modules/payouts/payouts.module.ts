import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { EarningsService } from './earnings.service';
import { Earning } from './entities/earning.entity';
import { PayoutAccount } from './entities/payout-account.entity';
import { Payout } from './entities/payout.entity';
import { PayoutsController } from './payouts.controller';
import { PayoutsService } from './payouts.service';

@Module({
  imports: [TypeOrmModule.forFeature([Earning, Payout, PayoutAccount])],
  controllers: [PayoutsController],
  providers: [EarningsService, PayoutsService],
  exports: [EarningsService],
})
export class PayoutsModule {}
