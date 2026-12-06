import { Controller, Get, HttpCode, Param, Post, Res, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Response } from 'express';
import { Public, ResponseMessage } from '../../common/decorators';
import { PublicService } from './public.service';

/** Routes used by the public page and its visitors. No token, rate-limited per IP. */
@ApiTags('Public')
@Public()
@UseGuards(ThrottlerGuard)
@Controller()
export class PublicController {
  constructor(private readonly publicService: PublicService) {}

  @Get('public/trees/:name')
  @ApiOperation({ summary: 'Profile, theme and enabled links of a tree, by name' })
  @ResponseMessage('PUBLIC_TREE_FETCHED', 'Tree fetched')
  getTree(@Param('name') name: string) {
    return this.publicService.getTree(name);
  }

  @Post('public/trees/:name/view')
  @HttpCode(202)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @ApiOperation({ summary: 'Count a page view' })
  @ResponseMessage('VIEW_RECORDED', 'View recorded')
  async recordView(@Param('name') name: string) {
    await this.publicService.recordView(name);
    return null;
  }

  @Get('r/:treeId/:linkId')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @ApiOperation({ summary: 'Count a click and redirect (302) to the link URL' })
  async redirect(
    @Param('treeId') treeId: string,
    @Param('linkId') linkId: string,
    @Res() res: Response,
  ) {
    const url = await this.publicService.resolveClick(treeId, linkId);
    res.setHeader('Cache-Control', 'no-store');
    res.redirect(302, url);
  }
}
