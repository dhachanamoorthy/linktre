import { Module } from '@nestjs/common';
import { LinkModule } from '../link/link.module';
import { TreeModule } from '../tree/tree.module';
import { AnalyticsController } from './analytics.controller';
import { AnalyticsDaoService } from './analytics.dao.service';
import { AnalyticsService } from './analytics.service';

@Module({
  imports: [TreeModule, LinkModule],
  controllers: [AnalyticsController],
  providers: [AnalyticsService, AnalyticsDaoService],
  exports: [AnalyticsDaoService],
})
export class AnalyticsModule {}
