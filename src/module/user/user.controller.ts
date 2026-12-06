import { Body, Controller, Get, HttpCode, NotFoundException, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '../../common/auth-user';
import { CurrentUser, ResponseMessage } from '../../common/decorators';
import { coded } from '../../common/errors';
import { UserDaoService } from './user.dao.service';
import { UserDoc } from './user.types';
import { UpdateMeDto } from './user.dto';

/** The caller's own profile. There is no route to read another user. */
@ApiTags('Me')
@ApiBearerAuth()
@Controller('me')
export class UserController {
  constructor(private readonly users: UserDaoService) {}

  @Post('sync')
  @HttpCode(200)
  @ApiOperation({ summary: 'Create or refresh the profile from the token; call after sign-in' })
  @ResponseMessage('USER_SYNCED', 'Profile synced')
  sync(@CurrentUser() user: AuthUser) {
    return this.users.syncFromToken(user);
  }

  @Get()
  @ResponseMessage('USER_FETCHED', 'Profile fetched')
  async get(@CurrentUser() user: AuthUser) {
    const found = await this.users.findByUid(user.uid);
    if (!found) {
      throw new NotFoundException(
        coded('USER_NOT_FOUND', 'Profile not found; call POST /me/sync first'),
      );
    }
    return found;
  }

  @Patch()
  @ApiOperation({ summary: 'Change display name or photo' })
  @ResponseMessage('USER_UPDATED', 'Profile updated')
  update(@CurrentUser() user: AuthUser, @Body() dto: UpdateMeDto) {
    const patch: Partial<Pick<UserDoc, 'displayName' | 'photoURL'>> = {};
    if (dto.displayName !== undefined) patch.displayName = dto.displayName;
    if (dto.photoURL !== undefined) patch.photoURL = dto.photoURL;
    return this.users.update(user.uid, patch);
  }
}
