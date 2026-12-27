import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { NotificationModule } from '../notifications/notification.module';
import { AffiliatesController } from './affiliates.controller';
import { AffiliatesService } from './affiliates.service';
import { AffiliateClick } from './entities/affiliate-click.entity';
import { Affiliate } from './entities/affiliate.entity';

@Module({
  imports: [
    TypeOrmModule.forFeature([Affiliate, AffiliateClick]),
    NotificationModule,
  ],
  controllers: [AffiliatesController],
  providers: [AffiliatesService],
  exports: [AffiliatesService],
})
export class AffiliatesModule {}
