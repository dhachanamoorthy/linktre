import { Module } from '@nestjs/common';
import { TreeModule } from '../tree/tree.module';
import { LinkController } from './link.controller';
import { LinkDaoService } from './link.dao.service';
import { LinkService } from './link.service';

@Module({
  imports: [TreeModule],
  controllers: [LinkController],
  providers: [LinkService, LinkDaoService],
  exports: [LinkDaoService],
})
export class LinkModule {}
