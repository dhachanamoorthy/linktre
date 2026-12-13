import { Controller, Delete, Get, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { AuthUser } from '../../common/auth-user';
import { CurrentUser, ResponseMessage } from '../../common/decorators';
import { AccountService } from './account.service';

@ApiTags('Me')
@ApiBearerAuth()
@UseGuards(ThrottlerGuard)
@Throttle({ default: { limit: 5, ttl: 60_000 } })
@Controller('me')
export class AccountController {
  constructor(private readonly account: AccountService) {}

  @Get('export')
  @ApiOperation({ summary: "A copy of the caller's profile, pages, links and analytics" })
  @ResponseMessage('ACCOUNT_EXPORTED', 'Data exported')
  export(@CurrentUser() user: AuthUser) {
    return this.account.export(user.uid);
  }

  @Delete()
  @ApiOperation({ summary: 'Delete the account and everything in it; needs a recent sign-in' })
  @ResponseMessage('ACCOUNT_DELETED', 'Account deleted')
  async delete(@CurrentUser() user: AuthUser) {
    await this.account.delete(user);
    return { uid: user.uid };
  }
}
