import { Body, Controller, Delete, Get, Param, Patch, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '../../common/auth-user';
import { CurrentUser, ResponseMessage } from '../../common/decorators';
import { LinkIdPipe, TreeIdPipe } from '../../common/ids';
import { CreateLinkDto, ReorderLinksDto, UpdateLinkDto } from './link.dto';
import { LinkService } from './link.service';

@ApiTags('Links')
@ApiBearerAuth()
@Controller('trees/:treeId/links')
export class LinkController {
  constructor(private readonly links: LinkService) {}

  @Get()
  @ApiOperation({ summary: 'All links of a tree, by position (including disabled ones)' })
  @ResponseMessage('LINKS_FETCHED', 'Links fetched')
  list(@CurrentUser() user: AuthUser, @Param('treeId', TreeIdPipe) treeId: string) {
    return this.links.list(user.uid, treeId);
  }

  @Post()
  @ApiOperation({ summary: 'Add a link at the end' })
  @ResponseMessage('LINK_CREATED', 'Link created')
  create(@CurrentUser() user: AuthUser, @Param('treeId', TreeIdPipe) treeId: string, @Body() dto: CreateLinkDto) {
    return this.links.create(user.uid, treeId, dto);
  }

  /** Declared before `:linkId` routes so "order" is not taken as a link id. */
  @Put('order')
  @ApiOperation({ summary: 'Reorder: send every link id in the new order' })
  @ResponseMessage('LINKS_REORDERED', 'Links reordered')
  reorder(
    @CurrentUser() user: AuthUser,
    @Param('treeId', TreeIdPipe) treeId: string,
    @Body() dto: ReorderLinksDto,
  ) {
    return this.links.reorder(user.uid, treeId, dto.ids);
  }

  @Patch(':linkId')
  @ApiOperation({ summary: 'Edit title or URL, or enable/disable' })
  @ResponseMessage('LINK_UPDATED', 'Link updated')
  update(
    @CurrentUser() user: AuthUser,
    @Param('treeId', TreeIdPipe) treeId: string,
    @Param('linkId', LinkIdPipe) linkId: string,
    @Body() dto: UpdateLinkDto,
  ) {
    return this.links.update(user.uid, treeId, linkId, dto);
  }

  @Delete(':linkId')
  @ResponseMessage('LINK_DELETED', 'Link deleted')
  async delete(
    @CurrentUser() user: AuthUser,
    @Param('treeId', TreeIdPipe) treeId: string,
    @Param('linkId', LinkIdPipe) linkId: string,
  ) {
    await this.links.delete(user.uid, treeId, linkId);
    return { id: linkId };
  }
}
