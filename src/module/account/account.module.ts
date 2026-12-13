import { Module } from '@nestjs/common';
import { AnalyticsModule } from '../analytics/analytics.module';
import { LinkModule } from '../link/link.module';
import { TreeModule } from '../tree/tree.module';
import { UserModule } from '../user/user.module';
import { AccountController } from './account.controller';
import { AccountService } from './account.service';
import { UserFilesService } from './user-files.service';

@Module({
  imports: [UserModule, TreeModule, LinkModule, AnalyticsModule],
  controllers: [AccountController],
  providers: [AccountService, UserFilesService],
})
export class AccountModule {}
