import { Module } from '@nestjs/common';
import { UserController } from './user.controller';
import { UserDaoService } from './user.dao.service';

@Module({
  controllers: [UserController],
  providers: [UserDaoService],
  exports: [UserDaoService],
})
export class UserModule {}
