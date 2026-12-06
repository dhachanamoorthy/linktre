import { Module } from '@nestjs/common';
import { TreeController } from './tree.controller';
import { TreeDaoService } from './tree.dao.service';
import { TreeService } from './tree.service';

@Module({
  controllers: [TreeController],
  providers: [TreeService, TreeDaoService],
  exports: [TreeService, TreeDaoService],
})
export class TreeModule {}
