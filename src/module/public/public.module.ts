import { Module } from '@nestjs/common';
import { AnalyticsModule } from '../analytics/analytics.module';
import { LinkModule } from '../link/link.module';
import { TreeModule } from '../tree/tree.module';
import { PublicController } from './public.controller';
import { PublicService } from './public.service';

@Module({
  imports: [TreeModule, LinkModule, AnalyticsModule],
  controllers: [PublicController],
  providers: [PublicService],
})
export class PublicModule {}
