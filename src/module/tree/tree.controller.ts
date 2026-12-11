import { Body, Controller, Delete, Get, Param, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { AuthUser } from '../../common/auth-user';
import { CurrentUser, Public, ResponseMessage } from '../../common/decorators';
import { TreeIdPipe } from '../../common/ids';
import { CreateTreeDto, UpdateTreeDto } from './tree.dto';
import { TreeService } from './tree.service';

@ApiTags('Trees')
@ApiBearerAuth()
@Controller('trees')
export class TreeController {
  constructor(private readonly trees: TreeService) {}

  @Get()
  @ApiOperation({ summary: "The caller's trees, newest first" })
  @ResponseMessage('TREES_FETCHED', 'Pages fetched')
  list(@CurrentUser() user: AuthUser) {
    return this.trees.listForOwner(user.uid);
  }

  @Post()
  @ApiOperation({ summary: 'Create a page with a unique public name' })
  @ResponseMessage('TREE_CREATED', 'Page created')
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateTreeDto) {
    return this.trees.create(user.uid, dto);
  }

  @Public()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get('names/:name/available')
  @ApiOperation({ summary: 'Whether a tree name can be used (public)' })
  @ResponseMessage('TREE_NAME_CHECKED', 'Name checked')
  checkName(@Param('name') name: string) {
    return this.trees.checkName(name);
  }

  @Get(':id')
  @ResponseMessage('TREE_FETCHED', 'Page fetched')
  get(@CurrentUser() user: AuthUser, @Param('id', TreeIdPipe) id: string) {
    return this.trees.getOwned(user.uid, id);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Rename or change profile, socials and theme' })
  @ResponseMessage('TREE_UPDATED', 'Page updated')
  update(@CurrentUser() user: AuthUser, @Param('id', TreeIdPipe) id: string, @Body() dto: UpdateTreeDto) {
    return this.trees.update(user.uid, id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete a tree with its links and analytics' })
  @ResponseMessage('TREE_DELETED', 'Page deleted')
  async delete(@CurrentUser() user: AuthUser, @Param('id', TreeIdPipe) id: string) {
    await this.trees.delete(user.uid, id);
    return { id };
  }
}
